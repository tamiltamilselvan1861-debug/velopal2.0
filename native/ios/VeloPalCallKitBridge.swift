import Foundation
import CallKit
import PushKit

/**
 * Native iOS CallKit + PushKit VoIP bridge for VeloPal incoming voice/video calls.
 * Connects APNs VoIP pushes directly to VeloPal's WebRTC `/calls/{callId}` session route.
 */
final class VeloPalCallKitBridge: NSObject, CXProviderDelegate, PKPushRegistryDelegate {
    private let provider: CXProvider
    private let callController = CXCallController()
    private var activeCallMap: [UUID: String] = [:]
    var onCallAction: ((_ callId: String, _ action: String) -> Void)?

    override init() {
        let config = CXProviderConfiguration(localizedName: "VeloPal")
        config.supportsVideo = true
        config.maximumCallsPerCallGroup = 1
        config.supportedHandleTypes = [.generic]
        self.provider = CXProvider(configuration: config)
        super.init()
        self.provider.setDelegate(self, queue: nil)
    }

    func registerVoIPPush() {
        let registry = PKPushRegistry(queue: .main)
        registry.delegate = self
        registry.desiredPushTypes = [.voIP]
    }

    func reportIncomingCall(callId: String, callerName: String, hasVideo: Bool) {
        let uuid = UUID()
        activeCallMap[uuid] = callId
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: callId)
        update.localizedCallerName = callerName
        update.hasVideo = hasVideo
        provider.reportNewIncomingCall(with: uuid, update: update) { _ in }
    }

    func providerDidReset(_ provider: CXProvider) {
        activeCallMap.removeAll()
    }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        if let callId = activeCallMap[action.callUUID] {
            onCallAction?(callId, "accept")
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        if let callId = activeCallMap[action.callUUID] {
            onCallAction?(callId, "decline")
            activeCallMap.removeValue(forKey: action.callUUID)
        }
        action.fulfill()
    }

    func pushRegistry(
        _ registry: PKPushRegistry,
        didUpdate pushCredentials: PKPushCredentials,
        for type: PKPushType
    ) {
        // Send pushCredentials.token hex string to users/{uid}/devices for VoIP APNs dispatch.
    }

    func pushRegistry(
        _ registry: PKPushRegistry,
        didReceiveIncomingPushWith payload: PKPushPayload,
        for type: PKPushType,
        completion: @escaping () -> Void
    ) {
        let dict = payload.dictionaryPayload
        let callId = (dict["callId"] as? String) ?? ""
        let callerName = (dict["callerName"] as? String) ?? "VeloPal Member"
        let hasVideo = (dict["callType"] as? String) == "video"
        if !callId.isEmpty {
            reportIncomingCall(callId: callId, callerName: callerName, hasVideo: hasVideo)
        }
        completion()
    }
}
