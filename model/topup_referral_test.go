package model

import (
	"fmt"
	"maps"
	"os"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

// External DSNs must point to disposable databases. All tables use a test prefix.
func TestTopUpReferralDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			var driver gorm.Dialector
			switch dialect {
			case "sqlite":
				driver = sqlite.Open(":memory:")
			case "mysql":
				dsn := os.Getenv("TEST_MYSQL_DSN")
				if dsn == "" {
					t.Skip("TEST_MYSQL_DSN not configured")
				}
				driver = mysql.Open(dsn)
			case "postgres":
				dsn := os.Getenv("TEST_POSTGRES_DSN")
				if dsn == "" {
					t.Skip("TEST_POSTGRES_DSN not configured")
				}
				driver = postgres.Open(dsn)
			}
			db, err := gorm.Open(driver, &gorm.Config{NamingStrategy: schema.NamingStrategy{TablePrefix: "topup_referral_test_"}})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			if dialect == "sqlite" {
				sqlDB.SetMaxOpenConns(1)
			}
			oldDB, oldLogDB := DB, LOG_DB
			oldMain, oldLog := common.MainDatabaseType(), common.LogDatabaseType()
			oldPayment := *operation_setting.GetPaymentSetting()
			oldUnit, oldRedis := common.QuotaPerUnit, common.RedisEnabled
			common.OptionMapRWMutex.Lock()
			oldOptions := common.OptionMap
			common.OptionMap = maps.Clone(oldOptions)
			if common.OptionMap == nil {
				common.OptionMap = make(map[string]string)
			}
			common.OptionMapRWMutex.Unlock()
			DB, LOG_DB = db, db
			common.SetDatabaseTypes(common.DatabaseType(dialect), common.DatabaseType(dialect))
			common.QuotaPerUnit, common.RedisEnabled = 500_000, false
			operation_setting.GetPaymentSetting().ComplianceConfirmed = true
			operation_setting.GetPaymentSetting().ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
			initCol()
			models := []any{&Option{}, &User{}, &TopUp{}, &Log{}, &RechargeRewardConfig{}, &RechargeRewardEvent{}, &UserGroupPass{}}
			t.Cleanup(func() {
				assert.NoError(t, db.Migrator().DropTable(models...))
				DB, LOG_DB = oldDB, oldLogDB
				common.SetDatabaseTypes(oldMain, oldLog)
				common.QuotaPerUnit, common.RedisEnabled = oldUnit, oldRedis
				*operation_setting.GetPaymentSetting() = oldPayment
				common.OptionMapRWMutex.Lock()
				common.OptionMap = oldOptions
				common.OptionMapRWMutex.Unlock()
				initCol()
				assert.NoError(t, sqlDB.Close())
			})
			require.NoError(t, db.AutoMigrate(models...))
			var version string
			query := "SELECT version()"
			if dialect == "sqlite" {
				query = "SELECT sqlite_version()"
			}
			require.NoError(t, db.Raw(query).Scan(&version).Error)
			t.Logf("database version: %s", version)

			t.Run("dashboard", testReferralDashboard)
			t.Run("configuration", testTopUpReferralConfiguration)
			t.Run("settlement", testTopUpReferralSettlement)
			t.Run("eligibility", testTopUpReferralEligibility)
			t.Run("rollback_and_retry", testTopUpReferralRollback)
			t.Run("concurrent_callbacks", testTopUpReferralConcurrentCallbacks)
			t.Run("concurrent_invitees", testTopUpReferralConcurrentInvitees)
		})
	}
}

func resetTopUpReferralFixture(t *testing.T, percent string) {
	t.Helper()
	for _, value := range []any{&User{}, &TopUp{}, &Log{}, &RechargeRewardEvent{}, &RechargeRewardConfig{}, &UserGroupPass{}} {
		require.NoError(t, DB.Unscoped().Where("1 = 1").Delete(value).Error)
	}
	require.NoError(t, UpdateOption(operation_setting.TopUpReferralRewardPercentOptionKey, percent))
	require.NoError(t, DB.Create(&[]User{
		{Id: 1, Username: "referral-grandparent", AffCode: "referral-1", Status: common.UserStatusEnabled},
		{Id: 2, Username: "referral-inviter", AffCode: "referral-2", Status: common.UserStatusEnabled, InviterId: 1, Quota: 100, AffQuota: 20, AffHistoryQuota: 30, AffCount: 7},
		{Id: 3, Username: "referral-invitee", AffCode: "referral-3", Status: common.UserStatusEnabled, InviterId: 2, Quota: 50},
	}).Error)
}

func testTopUpReferralConfiguration(t *testing.T) {
	key := operation_setting.TopUpReferralRewardPercentOptionKey
	for _, percent := range []string{"0", "0.01", "12.5", "10.25", "100"} {
		t.Run("save_"+percent, func(t *testing.T) {
			require.NoError(t, UpdateOption(key, percent))
			var option Option
			require.NoError(t, DB.Where(commonKeyCol+" = ?", key).First(&option).Error)
			assert.Equal(t, percent, option.Value)
			expected, err := decimal.NewFromString(percent)
			require.NoError(t, err)
			assert.Equal(t, expected.InexactFloat64(), operation_setting.GetTopUpReferralRewardPercent())
		})
	}
	for _, invalid := range []string{"", "-1", "100.01", "0.001", "NaN", "+Inf", "1e2147483647", "1e-2147483648", "text"} {
		t.Run("reject_"+invalid, func(t *testing.T) {
			require.NoError(t, UpdateOption(key, "10.25"))
			assert.Error(t, UpdateOption(key, invalid))
			assert.Error(t, UpdateOptionsBulk(map[string]string{key: invalid}))
			var option Option
			require.NoError(t, DB.Where(commonKeyCol+" = ?", key).First(&option).Error)
			assert.Equal(t, "10.25", option.Value)
			assert.Equal(t, 10.25, operation_setting.GetTopUpReferralRewardPercent())
		})
	}
}

func testTopUpReferralSettlement(t *testing.T) {
	providers := []struct {
		name     string
		amount   int64
		quota    int
		complete func(string) error
	}{
		{PaymentProviderEpay, 2, 1_000_000, func(trade string) error { _, err := RechargeEpay(trade, "alipay", ""); return err }},
		{PaymentProviderStripe, 2, 3_500_000, func(trade string) error { return Recharge(trade, "", "") }},
		{PaymentProviderCreem, 1_000_001, 1_000_001, func(trade string) error { return RechargeCreem(trade, "", "", "") }},
		{PaymentProviderWaffo, 2, 1_000_000, func(trade string) error { return RechargeWaffo(trade, "") }},
		{PaymentProviderWaffoPancake, 2, 1_000_000, RechargeWaffoPancake},
	}
	for _, provider := range providers {
		for _, manual := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s_manual_%v", provider.name, manual), func(t *testing.T) {
				resetTopUpReferralFixture(t, "12.5")
				order := TopUp{UserId: 3, TradeNo: "referral-paid", Amount: provider.amount, Money: 7, PaymentProvider: provider.name, PaymentMethod: provider.name, Status: common.TopUpStatusPending}
				require.NoError(t, order.Insert())
				complete := provider.complete
				if manual {
					complete = func(trade string) error { return ManualCompleteTopUp(trade, "") }
				}
				require.NoError(t, complete(order.TradeNo))
				// A changed rate cannot re-award a previously completed order.
				require.NoError(t, UpdateOption(operation_setting.TopUpReferralRewardPercentOptionKey, "50"))
				require.NoError(t, complete(order.TradeNo))
				require.NoError(t, provider.complete(order.TradeNo))
				var inviter, invitee, grandparent User
				require.NoError(t, DB.First(&inviter, 2).Error)
				require.NoError(t, DB.First(&invitee, 3).Error)
				require.NoError(t, DB.First(&grandparent, 1).Error)
				// 12.5% = one eighth; integer division specifies floor rounding.
				assert.Equal(t, 20+provider.quota/8, inviter.AffQuota)
				assert.Equal(t, 30+provider.quota/8, inviter.AffHistoryQuota)
				assert.Equal(t, 7, inviter.AffCount)
				assert.Equal(t, 100, inviter.Quota)
				assert.Equal(t, 50+provider.quota, invitee.Quota)
				assert.Zero(t, grandparent.AffQuota)
				var logCount, eventCount int64
				require.NoError(t, DB.Model(&Log{}).Where("user_id = ?", 2).Count(&logCount).Error)
				require.NoError(t, DB.Model(&RechargeRewardEvent{}).Where("top_up_id = ?", order.Id).Count(&eventCount).Error)
				assert.Equal(t, int64(1), logCount)
				assert.Equal(t, int64(1), eventCount)
			})
		}
	}

	t.Run("every_new_recharge_earns_rewards", func(t *testing.T) {
		resetTopUpReferralFixture(t, "10")
		for _, trade := range []string{"referral-first", "referral-second"} {
			order := TopUp{UserId: 3, TradeNo: trade, Amount: 2, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending}
			require.NoError(t, order.Insert())
			_, err := RechargeEpay(trade, "", "")
			require.NoError(t, err)
		}
		var inviter User
		require.NoError(t, DB.First(&inviter, 2).Error)
		assert.Equal(t, 200_020, inviter.AffQuota)
		assert.Equal(t, 200_030, inviter.AffHistoryQuota)
	})

	t.Run("large_wallet_credit_preserves_decimal_percentage", func(t *testing.T) {
		resetTopUpReferralFixture(t, "10.25")
		order := TopUp{UserId: 3, TradeNo: "referral-large", Amount: 10_000, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending}
		require.NoError(t, order.Insert())
		_, err := RechargeEpay(order.TradeNo, "", "")
		require.NoError(t, err)
		var inviter User
		require.NoError(t, DB.First(&inviter, 2).Error)
		assert.Equal(t, 512_500_020, inviter.AffQuota)
	})

	t.Run("full_percentage_preserves_wallet_boundary", func(t *testing.T) {
		resetTopUpReferralFixture(t, "100")
		order := TopUp{UserId: 3, TradeNo: "referral-wallet-boundary", Amount: common.MaxWalletQuota - 50, PaymentProvider: PaymentProviderCreem, Status: common.TopUpStatusPending}
		require.NoError(t, order.Insert())
		require.NoError(t, RechargeCreem(order.TradeNo, "", "", ""))
		var inviter, invitee User
		require.NoError(t, DB.First(&inviter, 2).Error)
		require.NoError(t, DB.First(&invitee, 3).Error)
		assert.Equal(t, common.MaxWalletQuota-30, inviter.AffQuota)
		assert.Equal(t, common.MaxWalletQuota-20, inviter.AffHistoryQuota)
		assert.Equal(t, common.MaxWalletQuota, invitee.Quota)
	})
}

func testTopUpReferralEligibility(t *testing.T) {
	for _, scenario := range []string{"disabled", "compliance_unconfirmed", "no_inviter", "self_invite", "deleted_inviter", "disabled_inviter", "missing_inviter", "sub_quota_unit", "balance_payment"} {
		t.Run(scenario, func(t *testing.T) {
			resetTopUpReferralFixture(t, "10")
			order := TopUp{UserId: 3, TradeNo: "referral-ineligible", Amount: 2, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending}
			switch scenario {
			case "disabled":
				require.NoError(t, UpdateOption(operation_setting.TopUpReferralRewardPercentOptionKey, "0"))
			case "compliance_unconfirmed":
				operation_setting.GetPaymentSetting().ComplianceConfirmed = false
				t.Cleanup(func() { operation_setting.GetPaymentSetting().ComplianceConfirmed = true })
			case "no_inviter":
				require.NoError(t, DB.Model(&User{}).Where("id = ?", 3).Update("inviter_id", 0).Error)
			case "self_invite":
				require.NoError(t, DB.Model(&User{}).Where("id = ?", 3).Update("inviter_id", 3).Error)
			case "deleted_inviter":
				require.NoError(t, DB.Delete(&User{}, 2).Error)
			case "disabled_inviter":
				require.NoError(t, DB.Model(&User{}).Where("id = ?", 2).Update("status", common.UserStatusDisabled).Error)
			case "missing_inviter":
				require.NoError(t, DB.Model(&User{}).Where("id = ?", 3).Update("inviter_id", 999).Error)
			case "sub_quota_unit":
				order.PaymentProvider, order.Amount = PaymentProviderCreem, 1
			case "balance_payment":
				order.PaymentProvider = PaymentProviderBalance
			}
			require.NoError(t, order.Insert())
			require.NoError(t, ManualCompleteTopUp(order.TradeNo, ""))
			var inviter, invitee User
			require.NoError(t, DB.Unscoped().First(&inviter, 2).Error)
			require.NoError(t, DB.First(&invitee, 3).Error)
			assert.Equal(t, 20, inviter.AffQuota)
			assert.Equal(t, 30, inviter.AffHistoryQuota)
			assert.Zero(t, invitee.AffQuota)
			assert.Greater(t, invitee.Quota, 50, "an ineligible referral must not block the purchased credit")
		})
	}
}

func testTopUpReferralRollback(t *testing.T) {
	for _, field := range []string{"aff_quota", "aff_history"} {
		t.Run(field+"_overflow", func(t *testing.T) {
			resetTopUpReferralFixture(t, "10")
			require.NoError(t, DB.Model(&User{}).Where("id = ?", 2).Update(field, common.MaxWalletQuota-1).Error)
			order := TopUp{UserId: 3, TradeNo: "referral-overflow", Amount: 2, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending}
			require.NoError(t, order.Insert())
			_, err := RechargeEpay(order.TradeNo, "", "")
			assert.ErrorIs(t, err, ErrWalletQuotaLimitExceeded)
			var invitee User
			require.NoError(t, DB.First(&invitee, 3).Error)
			assert.Equal(t, 50, invitee.Quota)
			require.NoError(t, DB.First(&order, order.Id).Error)
			assert.Equal(t, common.TopUpStatusPending, order.Status)
			var events, logs int64
			require.NoError(t, DB.Model(&RechargeRewardEvent{}).Count(&events).Error)
			require.NoError(t, DB.Model(&Log{}).Count(&logs).Error)
			assert.Zero(t, events)
			assert.Zero(t, logs)
			require.NoError(t, DB.Model(&User{}).Where("id = ?", 2).Updates(map[string]any{"aff_quota": 20, "aff_history": 30}).Error)
			_, err = RechargeEpay(order.TradeNo, "", "")
			require.NoError(t, err)
			_, err = RechargeEpay(order.TradeNo, "", "")
			require.NoError(t, err)
			var inviter User
			require.NoError(t, DB.First(&inviter, 2).Error)
			require.NoError(t, DB.First(&invitee, 3).Error)
			assert.Equal(t, 100_020, inviter.AffQuota)
			assert.Equal(t, 100_030, inviter.AffHistoryQuota)
			assert.Equal(t, 1_000_050, invitee.Quota)
		})
	}
	t.Run("failed_order_cannot_earn_reward", func(t *testing.T) {
		resetTopUpReferralFixture(t, "10")
		order := TopUp{UserId: 3, TradeNo: "referral-failed", Amount: 2, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusFailed}
		require.NoError(t, order.Insert())
		_, err := RechargeEpay(order.TradeNo, "", "")
		assert.ErrorIs(t, err, ErrTopUpStatusInvalid)
		var inviter User
		require.NoError(t, DB.First(&inviter, 2).Error)
		assert.Equal(t, 20, inviter.AffQuota)
	})
}

func testTopUpReferralConcurrentCallbacks(t *testing.T) {
	resetTopUpReferralFixture(t, "10")
	order := TopUp{UserId: 3, TradeNo: "referral-concurrent", Amount: 2, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending}
	require.NoError(t, order.Insert())
	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	wg.Go(func() {
		<-start
		_, err := RechargeEpay(order.TradeNo, "", "")
		results <- err
	})
	wg.Go(func() {
		<-start
		results <- ManualCompleteTopUp(order.TradeNo, "")
	})
	close(start)
	wg.Wait()
	close(results)
	for err := range results {
		require.NoError(t, err)
	}
	var inviter, invitee User
	require.NoError(t, DB.First(&inviter, 2).Error)
	require.NoError(t, DB.First(&invitee, 3).Error)
	assert.Equal(t, 100_020, inviter.AffQuota)
	assert.Equal(t, 100_030, inviter.AffHistoryQuota)
	assert.Equal(t, 1_000_050, invitee.Quota)
	var logs int64
	require.NoError(t, DB.Model(&Log{}).Where("user_id = ?", 2).Count(&logs).Error)
	assert.Equal(t, int64(1), logs)
}

func testTopUpReferralConcurrentInvitees(t *testing.T) {
	resetTopUpReferralFixture(t, "10")
	require.NoError(t, DB.Create(&User{Id: 4, Username: "referral-second-invitee", AffCode: "referral-4", Status: common.UserStatusEnabled, InviterId: 2}).Error)
	orders := []TopUp{
		{UserId: 3, TradeNo: "referral-concurrent-first", Amount: 2, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending},
		{UserId: 4, TradeNo: "referral-concurrent-second", Amount: 3, PaymentProvider: PaymentProviderEpay, Status: common.TopUpStatusPending},
	}
	require.NoError(t, DB.Create(&orders).Error)
	start := make(chan struct{})
	results := make(chan error, len(orders))
	var wg sync.WaitGroup
	for _, order := range orders {
		wg.Go(func() {
			<-start
			_, err := RechargeEpay(order.TradeNo, "", "")
			results <- err
		})
	}
	close(start)
	wg.Wait()
	close(results)
	for err := range results {
		require.NoError(t, err)
	}
	var inviter User
	require.NoError(t, DB.First(&inviter, 2).Error)
	assert.Equal(t, 250_020, inviter.AffQuota)
	assert.Equal(t, 250_030, inviter.AffHistoryQuota)
	assert.Equal(t, 7, inviter.AffCount)
}

func testReferralDashboard(t *testing.T) {
	resetTopUpReferralFixture(t, "0")
	require.NoError(t, DB.Create(&User{Id: 4, Username: "unpaid", AffCode: "four", InviterId: 2}).Error)
	require.NoError(t, DB.Delete(&User{}, 3).Error)
	result, err := GetReferralDashboard(&common.PageInfo{Page: 1, PageSize: 1}, "")
	require.NoError(t, err)
	assert.Equal(t, 2, result.Total)
	assert.Equal(t, ReferralStats{Invitees: 2, Earned: 30, Available: 20}, result.ReferralStats)
	rows := result.Items.([]ReferralInviter)
	require.Len(t, rows, 1)
	assert.Equal(t, 2, rows[0].ID)
	assert.Equal(t, ReferralStats{Invitees: 1, Earned: 30, Available: 20}, rows[0].ReferralStats)
	page := &common.PageInfo{Page: 1, PageSize: 10}
	require.NoError(t, GetReferralInvitees(page, 2))
	assert.Equal(t, 1, page.Total)
	invitees := page.Items.([]ReferralUser)
	require.Len(t, invitees, 1)
	assert.Equal(t, "unpaid", invitees[0].Username)
	filtered, err := GetReferralDashboard(page, "grandparent")
	require.NoError(t, err)
	assert.Equal(t, 1, filtered.Total)
	assert.Equal(t, ReferralStats{Invitees: 1}, filtered.ReferralStats)
}
