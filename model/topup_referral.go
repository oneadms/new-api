package model

import (
	"errors"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// topUpReferralReward is emitted only after the encompassing recharge
// transaction commits. The existing recharge event and order status provide
// the durable, per-order idempotency boundary.
type topUpReferralReward struct {
	InviterID int
	UserID    int
	TradeNo   string
	Quota     int
	Percent   float64
}

func (reward *topUpReferralReward) record() {
	if reward == nil {
		return
	}
	RecordLog(reward.InviterID, LogTypeSystem, common.NewMessage(
		"Referral top-up reward: {{quota}} ({{percent}}% of user #{{user_id}}'s top-up, order {{trade_no}})",
		map[string]any{
			"quota":    logger.FormatQuota(reward.Quota),
			"percent":  reward.Percent,
			"user_id":  reward.UserID,
			"trade_no": reward.TradeNo,
		},
	))
}

// creditTopUpReferralRewardTx must run inside the order's settlement
// transaction, after its paid status has been verified. Only purchased wallet
// credits qualify; redemption, subscriptions and balance transfers do not.
func creditTopUpReferralRewardTx(tx *gorm.DB, topUp *TopUp, rechargeQuota int64) (*topUpReferralReward, error) {
	percent := operation_setting.GetTopUpReferralRewardPercent()
	if percent == 0 {
		return nil, nil
	}
	if topUp.Status != common.TopUpStatusSuccess {
		return nil, ErrTopUpStatusInvalid
	}
	switch topUp.PaymentProvider {
	case PaymentProviderEpay, PaymentProviderStripe, PaymentProviderCreem, PaymentProviderWaffo, PaymentProviderWaffoPancake:
	default:
		return nil, nil
	}
	if rechargeQuota <= 0 || rechargeQuota > common.MaxWalletQuota {
		return nil, ErrInvalidTopUpQuota
	}

	var user User
	if err := tx.Select("id", "inviter_id").Where("id = ?", topUp.UserId).First(&user).Error; err != nil {
		return nil, err
	}
	if user.InviterId <= 0 || user.InviterId == user.Id {
		return nil, nil
	}

	// Round down to an integral quota unit, never beyond the configured share.
	quota, err := common.WalletQuotaFromDecimalStrict(decimal.NewFromInt(rechargeQuota).
		Mul(decimal.NewFromFloat(percent)).Div(decimal.NewFromInt(100)).Floor())
	if err != nil {
		return nil, err
	}
	if quota == 0 {
		return nil, nil
	}
	credit := tx.Model(&User{}).
		Where("id = ? AND status = ? AND aff_quota <= ? AND aff_history <= ?",
			user.InviterId, common.UserStatusEnabled, common.MaxWalletQuota-quota, common.MaxWalletQuota-quota).
		Updates(map[string]any{
			"aff_quota":   gorm.Expr("aff_quota + ?", quota),
			"aff_history": gorm.Expr("aff_history + ?", quota),
		})
	if credit.Error != nil {
		return nil, credit.Error
	}
	if credit.RowsAffected == 0 {
		var inviter User
		err := tx.Select("id", "status").Where("id = ?", user.InviterId).First(&inviter).Error
		if errors.Is(err, gorm.ErrRecordNotFound) || (err == nil && inviter.Status != common.UserStatusEnabled) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		// Keep the order pending on overflow: a retry must not lose a reward
		// or credit the paying user's wallet a second time.
		return nil, ErrWalletQuotaLimitExceeded
	}

	return &topUpReferralReward{
		InviterID: user.InviterId,
		UserID:    user.Id,
		TradeNo:   topUp.TradeNo,
		Quota:     quota,
		Percent:   percent,
	}, nil
}
