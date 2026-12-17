plugins {
    id("com.android.application") version "9.5.3"
}

android {
    namespace = "com.example.plain"
    compileSdk = 36
    enableKotlin = false

    defaultConfig {
        minSdk = 21
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
}

dependencies {
    implementation("io.github.ayushhgit:insightflow-android:0.1.0")
}
