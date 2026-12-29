package model

import (
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type ReferralUser struct {
	ID          int    `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	CreatedAt   int64  `json:"created_at"`
}

type ReferralStats struct {
	Invitees  int64 `json:"invitees"`
	Earned    int64 `json:"earned"`
	Available int64 `json:"available"`
}

type ReferralInviter struct {
	ReferralUser
	ReferralStats
}

type ReferralDashboard struct {
	*common.PageInfo
	ReferralStats
}

func GetReferralDashboard(page *common.PageInfo, keyword string) (*ReferralDashboard, error) {
	// aff_count only increments when a registration bonus is paid. Count the
	// same direct relationships shown in the detail view, including unpaid ones.
	links := DB.Model(&User{}).Select("inviter_id AS referrer, COUNT(*) AS invitees").
		Where("inviter_id > 0 AND inviter_id <> id").Group("inviter_id")
	query := DB.Model(&User{}).Joins("LEFT JOIN (?) AS links ON links.referrer = id", links).
		Where("links.invitees IS NOT NULL OR aff_history > 0 OR aff_quota > 0")
	if keyword != "" {
		id, _ := strconv.Atoi(keyword)
		pattern := "%" + keyword + "%"
		query = query.Where("id = ? OR username LIKE ? OR display_name LIKE ?", id, pattern, pattern)
	}
	var summary struct {
		Total int
		ReferralStats
	}
	err := query.Session(&gorm.Session{}).Select("COUNT(*) AS total, COALESCE(SUM(invitees),0) AS invitees, COALESCE(SUM(aff_history),0) AS earned, COALESCE(SUM(aff_quota),0) AS available").
		Scan(&summary).Error
	if err != nil {
		return nil, err
	}
	var rows []ReferralInviter
	err = query.Select("id, username, display_name, created_at, COALESCE(links.invitees,0) AS invitees, aff_history AS earned, aff_quota AS available").
		Order("invitees DESC, earned DESC, id DESC").
		Offset(page.GetStartIdx()).Limit(page.GetPageSize()).Find(&rows).Error
	if err != nil {
		return nil, err
	}
	page.SetItems(rows)
	page.SetTotal(summary.Total)
	return &ReferralDashboard{page, summary.ReferralStats}, nil
}

func GetReferralInvitees(page *common.PageInfo, inviterID int) error {
	query := DB.Model(&User{}).Where("inviter_id = ? AND id <> ?", inviterID, inviterID)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return err
	}
	var rows []ReferralUser
	if err := query.Select("id, username, display_name, created_at").Order("id DESC").
		Offset(page.GetStartIdx()).Limit(page.GetPageSize()).Find(&rows).Error; err != nil {
		return err
	}
	page.SetTotal(int(total))
	page.SetItems(rows)
	return nil
}
