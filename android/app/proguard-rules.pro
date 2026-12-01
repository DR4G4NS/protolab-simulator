-keep @androidx.annotation.Keep class com.protolab.simulator.ProtoLabBridge { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
