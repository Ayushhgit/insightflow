plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

/** From -PIF_KEY=… or from the environment. */
fun setting(name: String) = providers.gradleProperty(name).orElse(providers.environmentVariable(name)).getOrElse("")

android {
    namespace = "dev.insightflow.cornershop"
    compileSdk { version = release(37) { minorApiLevel = 1 } }

    defaultConfig {
        applicationId = "dev.insightflow.cornershop"
        minSdk = 24
        targetSdk = 36
        versionCode = 45
        versionName = "1.2.3"
        manifestPlaceholders["IF_KEY"] = setting("IF_KEY")
        manifestPlaceholders["IF_HOST"] = setting("IF_HOST")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.getByName("debug") // installs anywhere, good enough for an example
        }
    }

    buildFeatures { compose = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("io.github.ayushhgit:insightflow-android:0.1.0")

    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.fragment:fragment:1.9.2")
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
}
