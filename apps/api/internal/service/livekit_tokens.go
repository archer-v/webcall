package service

import (
	"time"

	"github.com/livekit/protocol/auth"

	"webcall/apps/api/internal/domain"
)

type TokenIssuer interface {
	IssueRoomCredentials(roomID string, user domain.User) (domain.RoomCredentials, error)
}

type LiveKitConfig struct {
	URL       string
	APIKey    string
	APISecret string
	TokenTTL  time.Duration
}

type LiveKitTokenIssuer struct {
	config LiveKitConfig
}

func NewLiveKitTokenIssuer(config LiveKitConfig) *LiveKitTokenIssuer {
	if config.TokenTTL == 0 {
		config.TokenTTL = time.Hour
	}
	return &LiveKitTokenIssuer{config: config}
}

func (i *LiveKitTokenIssuer) IssueRoomCredentials(roomID string, user domain.User) (domain.RoomCredentials, error) {
	canPublish := true
	canSubscribe := true
	canPublishData := true

	token, err := auth.NewAccessToken(i.config.APIKey, i.config.APISecret).
		SetIdentity(user.ID).
		SetName(user.NumericID).
		SetValidFor(i.config.TokenTTL).
		SetVideoGrant(&auth.VideoGrant{
			RoomJoin:       true,
			Room:           roomID,
			CanPublish:     &canPublish,
			CanSubscribe:   &canSubscribe,
			CanPublishData: &canPublishData,
		}).
		ToJWT()
	if err != nil {
		return domain.RoomCredentials{}, err
	}

	return domain.RoomCredentials{
		RoomID: roomID,
		URL:    i.config.URL,
		Token:  token,
	}, nil
}
