package operation_setting

import (
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
)

const TopUpReferralRewardPercentOptionKey = "TopUpReferralRewardPercent"

var referralRewardPercentPattern = regexp.MustCompile(`^[0-9]{1,3}(\.[0-9]{1,2})?$`)

func parseTopUpReferralRewardPercent(value string) (decimal.Decimal, error) {
	value = strings.TrimSpace(value)
	invalid := common.NewMessage("Top-up referral reward percentage must be between 0 and 100, with at most 2 decimal places")
	// Restrict the representation before decimal parsing, including exponent
	// notation, so an untrusted setting cannot trigger unbounded arithmetic.
	if !referralRewardPercentPattern.MatchString(value) {
		return decimal.Zero, invalid
	}
	percent, err := decimal.NewFromString(value)
	if err != nil || percent.GreaterThan(decimal.NewFromInt(100)) {
		return decimal.Zero, invalid
	}
	return percent, nil
}

func ValidateTopUpReferralRewardPercent(value string) error {
	_, err := parseTopUpReferralRewardPercent(value)
	return err
}

// GetTopUpReferralRewardPercent returns the effective percentage. Missing or
// invalid persisted settings and unconfirmed payment terms fail closed.
func GetTopUpReferralRewardPercent() float64 {
	if !IsPaymentComplianceConfirmed() {
		return 0
	}
	common.OptionMapRWMutex.RLock()
	value := common.OptionMap[TopUpReferralRewardPercentOptionKey]
	common.OptionMapRWMutex.RUnlock()
	percent, err := parseTopUpReferralRewardPercent(value)
	if err != nil {
		return 0
	}
	return percent.InexactFloat64()
}
