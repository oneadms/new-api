package battle

import (
	"cmp"
	"errors"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

type WaitingRoom struct {
	RoomId  string `json:"room_id"`
	Players int    `json:"players"`
}

// The lobby never reads a room's simulation maps. A seat includes registrations
// in flight, so simultaneous requests cannot overfill or split the same queue.
func (m *Manager) WaitingRooms() []WaitingRoom {
	settings := MatchSettings()
	rooms := make([]WaitingRoom, 0)
	if !settings.Enabled {
		return rooms
	}
	m.mu.Lock()
	for _, r := range m.rooms {
		if !r.locked && !r.termsChanged(settings) && r.seats < settings.MaxPlayersPerRoom {
			rooms = append(rooms, WaitingRoom{RoomId: r.id, Players: r.seats})
		}
	}
	m.mu.Unlock()
	slices.SortFunc(rooms, func(a, b WaitingRoom) int {
		return cmp.Or(cmp.Compare(b.Players, a.Players), strings.Compare(a.RoomId, b.RoomId))
	})
	return rooms
}

func (m *Manager) reserveSeat(userId int, action, roomId string, settings operation_setting.BattleSetting) (*Room, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !settings.Enabled {
		return nil, ErrBattleDisabled
	}
	if m.seated[userId] != nil {
		return nil, errors.New("You are already in a room")
	}
	if action == "" && roomId != "" && roomId != "lobby" {
		action = "join"
	}
	var room *Room
	switch action {
	case "join":
		room = m.rooms[roomId]
		if room == nil || room.locked || room.termsChanged(settings) {
			return nil, errors.New("Room is no longer available")
		}
		if room.seats >= settings.MaxPlayersPerRoom {
			return nil, errors.New("room full")
		}
	case "quick", "":
		for _, candidate := range m.rooms {
			if candidate.locked || candidate.termsChanged(settings) || candidate.seats >= settings.MaxPlayersPerRoom {
				continue
			}
			if room == nil || candidate.seats > room.seats || (candidate.seats == room.seats && candidate.id < room.id) {
				room = candidate
			}
		}
	case "create":
	default:
		return nil, errors.New("Connection failed")
	}
	if room == nil {
		id := strings.ToUpper(common.GetUUID()[:8])
		for m.rooms[id] != nil {
			id = strings.ToUpper(common.GetUUID()[:8])
		}
		room = newRoom(id, m)
		room.entryQuota = settings.MatchEntryQuota
		room.capQuota = settings.CapQuota
		m.rooms[id] = room
		go room.run()
	}
	room.seats++
	m.seated[userId] = room
	return room, nil
}

func (r *Room) releaseSeat(userId int) {
	m := r.manager
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.seated[userId] != r {
		return
	}
	delete(m.seated, userId)
	r.seats--
	if r.seats == 0 {
		r.retired = true
		if m.rooms[r.id] == r {
			delete(m.rooms, r.id)
		}
	}
}

func (r *Room) termsChanged(settings operation_setting.BattleSetting) bool {
	return r.entryQuota > 0 && (r.entryQuota != settings.MatchEntryQuota || r.capQuota != settings.CapQuota)
}
