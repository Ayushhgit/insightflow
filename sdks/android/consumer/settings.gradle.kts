// The smallest app that can use the published library: one activity in Java, no AndroidX, shrunk by R8. CI builds it to
// prove that what servers hand out in /maven is complete and needs nothing else.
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
        maven {
            // A running server with -Pmaven=http://localhost:5190/maven, otherwise the files it would serve.
            url = uri(providers.gradleProperty("maven").getOrElse("../../../app/public/maven"))
            isAllowInsecureProtocol = true
            content { includeGroup("io.github.ayushhgit") }
        }
    }
}

rootProject.name = "insightflow-consumer"
