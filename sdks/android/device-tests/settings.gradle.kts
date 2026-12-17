// What only a real Android can show: what ends up in pictures, what a finger hits, what becomes of screens. CI runs these
// tests on emulators with old and new versions of Android.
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

rootProject.name = "insightflow-device-tests"
includeBuild("..")
