plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// CI 用 GitHub Actions 的运行序号作为 versionCode，保证每次发布都能覆盖安装
val buildNumber = providers.environmentVariable("GITHUB_RUN_NUMBER").orElse("1").get().toInt()

// 发布签名：四项 GitHub Secrets 均非空时用正式密钥；否则复用 ../android/keystore/shared-debug.jks，
// 保证不同 CI 构建之间签名一致、可以直接覆盖升级（详见 android-llm/README.md）
val releaseStorePath = providers.environmentVariable("ANDROID_KEYSTORE_PATH").orNull?.takeIf { it.isNotBlank() }
val releaseStorePassword = providers.environmentVariable("ANDROID_KEYSTORE_PASSWORD").orNull?.takeIf { it.isNotBlank() }
val releaseKeyAlias = providers.environmentVariable("ANDROID_KEY_ALIAS").orNull?.takeIf { it.isNotBlank() }
val releaseKeyPassword = providers.environmentVariable("ANDROID_KEY_PASSWORD").orNull?.takeIf { it.isNotBlank() }
val hasReleaseSigning = releaseStorePath != null &&
    releaseStorePassword != null &&
    releaseKeyAlias != null &&
    releaseKeyPassword != null
val sharedDebugStore = rootProject.file("../android/keystore/shared-debug.jks")

// 零重复离线资源同步：构建时从仓库 ../llm 与 ../assets/icon.svg 按白名单同步到生成目录，
// 通过 WebViewAssetLoader 以 https://appassets.androidplatform.net/llm/index.html 提供离线访问
val generatedLlmAssetsDir = layout.buildDirectory.dir("generated/llm-assets")
val syncLlmAssets = tasks.register<Sync>("syncLlmAssets") {
    from(rootProject.file("../llm")) {
        include("index.html", "styles.css", "js/*.js")
        into("llm")
    }
    from(rootProject.file("../assets/icon.svg")) {
        into("assets")
    }
    into(generatedLlmAssetsDir)
}

android {
    namespace = "io.github.mtxrym.llmguide"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.mtxrym.llmguide"
        minSdk = 26
        targetSdk = 36
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
    }

    androidResources {
        localeFilters += listOf("zh", "en")
    }

    lint {
        textReport = true
    }

    signingConfigs {
        create("shared") {
            storeFile = sharedDebugStore
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseStorePath!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("shared")
            applicationIdSuffix = ".debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("shared")
        }
    }

    sourceSets {
        getByName("main") {
            assets.srcDir(generatedLlmAssetsDir)
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

tasks.configureEach {
    if (name != "syncLlmAssets" &&
        (
            name == "preBuild" ||
                (name.startsWith("merge") && name.endsWith("Assets")) ||
                (name.startsWith("generate") && name.contains("Lint")) ||
                name.startsWith("lintAnalyze") ||
                name.startsWith("lintVitalAnalyze")
            )
    ) {
        dependsOn(syncLlmAssets)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.webkit)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons)
    debugImplementation(libs.compose.ui.tooling)

    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)

    testImplementation(libs.junit)
}
