plugins {
    id("com.android.library")
    `maven-publish`
}

group = "io.github.ayushhgit"
version = "0.1.0"

android {
    namespace = "dev.insightflow"
    compileSdk = 36
    // Java only: an app written in Java must not get the Kotlin runtime from us.
    enableKotlin = false

    defaultConfig {
        minSdk = 21
        consumerProguardFiles("consumer-rules.pro")
        buildConfigField("String", "VERSION", "\"$version\"")
        // Newer APIs are only used behind version checks, so apps that compile against an old SDK can use the library.
        aarMetadata { minCompileSdk = 21 }
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }

    publishing {
        singleVariant("release") { withSourcesJar() }
    }

    testOptions { unitTests.isReturnDefaultValues = true }

    lint {
        abortOnError = true
        // Calling something an old Android version doesn't have would crash the host app.
        error += listOf("NewApi", "InlinedApi")
    }
}

dependencies {
    // Used when the app has them, never required: nothing here reaches the published library's dependencies.
    compileOnly("androidx.annotation:annotation:1.9.1")
    compileOnly("androidx.fragment:fragment:1.6.2")
    compileOnly("androidx.navigation:navigation-runtime:2.7.7")
    compileOnly("androidx.compose.ui:ui:1.9.4")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}

publishing {
    publications {
        register<MavenPublication>("release") {
            artifactId = "insightflow-android"
            afterEvaluate { from(components["release"]) }
            pom {
                name = "InsightFlow for Android"
                description = "App analytics, session replay and heatmaps for InsightFlow, the open-source analytics server."
                url = "https://github.com/Ayushhgit/insightflow"
                licenses {
                    license {
                        name = "MIT"
                        url = "https://opensource.org/license/mit"
                    }
                }
                developers { developer { id = "Ayushhgit" } }
                scm { url = "https://github.com/Ayushhgit/insightflow" }
            }
        }
    }
    repositories {
        // Every InsightFlow server serves app/public as static files, and so hosts this library for its own users.
        maven {
            name = "Server"
            url = uri(rootDir.resolve("../../app/public/maven"))
        }
    }
}
