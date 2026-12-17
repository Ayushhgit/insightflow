package dev.insightflow.devicetests

import android.app.Activity
import android.os.Bundle
import android.view.LayoutInflater
import android.view.ViewGroup
import android.widget.TextView
import androidx.fragment.app.Fragment
import androidx.fragment.app.FragmentActivity
import dev.insightflow.InsightFlow
import dev.insightflow.InsightFlowOptions

/** An empty activity. Every test says what to put on it. */
open class Stage : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setUp(this)
    }

    companion object {
        var setUp: (Stage) -> Unit = {}
    }
}

class FormActivity : Stage()
class RowsActivity : Stage()
class DialogsActivity : Stage()
class SecureActivity : Stage()
class ComposeActivity : Stage()
class FragmentsActivity : Stage()
class NavigationActivity : Stage()
class NamedActivity : Stage()

/** To make room for the keyboard, Android moves this one's whole window up. */
class PannedActivity : Stage()

/** Runs in a process of its own, where the SDK has to keep quiet. */
class ElsewhereActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        InsightFlow.start(this, "if_devicetests", intent.getStringExtra("server")!!, InsightFlowOptions().debug(true))
        InsightFlow.track("elsewhere")
        setContentView(TextView(this).apply { text = "Elsewhere" })
    }
}

class ProfileFragment : Fragment() {
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?) =
        TextView(context).apply { text = "Your profile" }
}

class SettingsFragment : Fragment() {
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?) =
        TextView(context).apply { text = "Your settings" }
}
