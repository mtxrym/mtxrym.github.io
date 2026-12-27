# kotlinx.serialization：保留可能用到的注解与元数据
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers @kotlinx.serialization.Serializable class io.github.mtxrym.llmguide.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class io.github.mtxrym.llmguide.**$$serializer { *; }

# WebView @JavascriptInterface 桥接方法防 R8 混淆与裁剪
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# OkHttp 可选依赖
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
