package com.mobileagent.agent

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class DeviceAgentPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(
            DeviceAgentModule(reactContext),
            ModelManagerModule(reactContext),
            VoiceIOModule(reactContext),
            PlansModule(reactContext),
            AppLaunchModule(reactContext),
            NetSecretsModule(reactContext),
            FilesModule(reactContext),
            PhoneFilesModule(reactContext),
            PlacesModule(reactContext),
            LanguageModule(reactContext),
            ContactPickerModule(reactContext),
            NeedleModule(reactContext),
            DexMeshModule(reactContext),
            DayModule(reactContext),
            TaskDoneModule(reactContext)
        )

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}
