package dev.insightflow.cornershop

import android.os.Bundle
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.fragment.app.Fragment
import dev.insightflow.InsightFlow
import kotlinx.coroutines.delay

private val Coffee = Color(0xFF7C2D12)
private val Cream = Color(0xFFFFF7ED)
private val Leaf = Color(0xFF15803D)

/** The cart, drawn with Jetpack Compose. What is typed into the coupon field is never recorded. */
class CartFragment : Fragment() {
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?) =
        ComposeView(requireContext()).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent {
                MaterialTheme(lightColorScheme(primary = Coffee, surface = Cream, background = Cream)) { Cart() }
            }
        }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun Cart() {
    var coupon by rememberSaveable { mutableStateOf("") }
    var status by rememberSaveable { mutableStateOf("1 item") }
    var confirming by remember { mutableStateOf(false) }

    Column(
        Modifier
            .fillMaxSize()
            .background(Cream)
            .semantics { testTagsAsResourceId = true } // so that test tools find the controls by their tags
            .verticalScroll(rememberScrollState())
            .safeDrawingPadding()
            .padding(24.dp),
        Arrangement.spacedBy(16.dp),
    ) {
        Text("Your cart", color = Coffee, style = MaterialTheme.typography.headlineMedium)
        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Row(Modifier.fillMaxWidth().padding(16.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
                Image(painterResource(R.drawable.cup), contentDescription = null, Modifier.size(48.dp))
                Text("Filter coffee", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                Text("₹180", color = Leaf, style = MaterialTheme.typography.titleMedium)
            }
        }
        OutlinedTextField(
            value = coupon,
            onValueChange = { coupon = it },
            modifier = Modifier.fillMaxWidth().testTag("coupon"),
            label = { Text("Coupon code") },
            singleLine = true,
        )
        Button(
            onClick = {
                InsightFlow.track("checkout_started", mapOf("items" to 1, "total" to 180, "currency" to "INR"))
                confirming = true
            },
            Modifier.fillMaxWidth().testTag("checkout"),
        ) { Text("Checkout") }
        OutlinedButton(
            onClick = {
                InsightFlow.identify("user-42", mapOf("plan" to "pro"))
                status = "Signed in"
            },
            Modifier.fillMaxWidth().testTag("sign-in"),
        ) { Text("Sign in") }
        TextButton(
            onClick = { throw IllegalStateException("Cart total is not a number") },
            Modifier.fillMaxWidth().testTag("break-things"),
        ) { Text("Break things") }
        Text(status, color = Leaf)
    }

    if (confirming) {
        OrderPlaced {
            confirming = false
            status = "Order placed"
        }
    }
}

/** A dialog that closes by itself. It is a window of its own, and has to be in the pictures too. */
@Composable
private fun OrderPlaced(onGone: () -> Unit) {
    LaunchedEffect(Unit) {
        delay(3000)
        onGone()
    }
    Dialog(onGone) {
        Card(shape = RoundedCornerShape(24.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(32.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
                Image(painterResource(R.drawable.cup), contentDescription = null, Modifier.size(72.dp))
                Text("Order placed", color = Leaf, style = MaterialTheme.typography.headlineSmall)
                Text("Your coffee is on its way.")
            }
        }
    }
}
