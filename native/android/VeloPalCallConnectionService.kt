package com.velopal.app.calling

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.telecom.Connection
import android.telecom.ConnectionRequest
import android.telecom.ConnectionService
import android.telecom.DisconnectCause
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager

/**
 * Native Android Telecom ConnectionService bridge for VeloPal incoming VoIP/WebRTC calls.
 * Hooked from FirebaseMessagingService when an FCM data message has `type == "call"`.
 */
class VeloPalCallConnectionService : ConnectionService() {

    override fun onCreateIncomingConnection(
        connectionManagerPhoneAccount: PhoneAccountHandle?,
        request: ConnectionRequest?
    ): Connection {
        val extras = request?.extras ?: Bundle()
        val callId = extras.getString("callId").orEmpty()
        val callerName = extras.getString("callerName").orEmpty().ifBlank { "VeloPal Member" }
        val callType = extras.getString("callType").orEmpty().ifBlank { "audio" }

        return VeloPalCallConnection(callId, callType).apply {
            setCallerDisplayName(callerName, TelecomManager.PRESENTATION_ALLOWED)
            setAddress(
                Uri.fromParts("velopal", callId, null),
                TelecomManager.PRESENTATION_ALLOWED
            )
            setInitializing()
            setRinging()
        }
    }

    inner class VeloPalCallConnection(
        private val callId: String,
        private val callType: String
    ) : Connection() {

        init {
            connectionCapabilities = CAPABILITY_MUTE or CAPABILITY_SUPPORT_HOLD
            audioModeIsVoip = true
        }

        override fun onAnswer() {
            setActive()
            launchVeloPalRoute("accept")
        }

        override fun onReject() {
            setDisconnected(DisconnectCause(DisconnectCause.REJECTED))
            destroy()
            launchVeloPalRoute("decline")
        }

        override fun onDisconnect() {
            setDisconnected(DisconnectCause(DisconnectCause.LOCAL))
            destroy()
        }

        private fun launchVeloPalRoute(action: String) {
            val url = "https://velopal.app/?call=$callId&action=$action&type=$callType"
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            applicationContext.startActivity(intent)
        }
    }
}
