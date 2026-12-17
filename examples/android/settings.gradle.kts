pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "corner-shop"
include(":app")

// Builds the SDK from this repository. Your own app gets it from your InsightFlow server: see sdks/android/README.md.
includeBuild("../../sdks/android")
