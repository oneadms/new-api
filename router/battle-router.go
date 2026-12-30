package router

import (
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"

	"github.com/gin-gonic/gin"
)

func SetBattleRouter(router *gin.Engine) {
	battleRoute := router.Group("/api/battle")
	battleRoute.Use(middleware.RouteTag("api"))
	battleRoute.Use(middleware.GlobalAPIRateLimit())
	{
		battleRoute.GET("/rooms", middleware.UserAuth(), controller.GetBattleRooms)
		battleRoute.GET("/status", middleware.UserAuth(), controller.GetBattleStatus)
		battleRoute.POST("/match/start", middleware.AdminAuth(), controller.StartBattleMatch)
		battleRoute.GET("/ws", middleware.WebSocketUserAuth("new-api-bearer."), controller.BattleWebSocket)
	}
}
