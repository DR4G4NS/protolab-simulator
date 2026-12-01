plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.protolab.simulator"
    compileSdk = 36
    buildToolsVersion = "35.0.0"
    defaultConfig {
        applicationId = "com.protolab.simulator"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "2.0.0"
    }
    buildFeatures { buildConfig = true }
    fun signingValue(key: String) = providers.gradleProperty(key).orElse(providers.environmentVariable(key)).orNull
    val signingValues = listOf("PROTOLAB_KEYSTORE_PATH", "PROTOLAB_KEYSTORE_PASSWORD",
        "PROTOLAB_KEY_ALIAS", "PROTOLAB_KEY_PASSWORD").map(::signingValue)
    val distribution = if (signingValues.all { it.isNullOrBlank() }) null else {
        require(signingValues.none { it.isNullOrBlank() }) { "Incomplete ProtoLab release signing configuration" }
        signingConfigs.create("distribution") {
            storeFile = rootProject.file(signingValues[0]!!)
            storePassword = signingValues[1]
            keyAlias = signingValues[2]
            keyPassword = signingValues[3]
        }
    }
    buildTypes {
        release {
            signingConfig = distribution ?: signingConfigs.getByName("debug")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin.compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)

val webDist = rootProject.layout.projectDirectory.dir("../dist")
val syncWebAssets by tasks.registering(Sync::class) {
    from(webDist)
    into(layout.projectDirectory.dir("src/main/assets/www"))
}
tasks.named("preBuild") {
    dependsOn(syncWebAssets)
    doFirst { check(webDist.file("index.html").asFile.isFile) { "Build the frontend with bun run build first." } }
}

dependencies {
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.core:core-splashscreen:1.0.1")
}
