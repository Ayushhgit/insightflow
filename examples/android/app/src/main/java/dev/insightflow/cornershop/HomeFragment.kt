package dev.insightflow.cornershop

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.fragment.app.Fragment

/** The shop window: plain views from a layout. The loyalty card in it is masked with android:tag="if-mask". */
class HomeFragment : Fragment(R.layout.fragment_home) {
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        view.findViewById<View>(R.id.product_filter_coffee).setOnClickListener {
            open(R.string.filter_coffee, R.string.filter_coffee_price)
        }
        view.findViewById<View>(R.id.product_masala_chai).setOnClickListener {
            open(R.string.masala_chai, R.string.masala_chai_price)
        }
        view.findViewById<View>(R.id.open_cart).setOnClickListener {
            parentFragmentManager.beginTransaction().replace(R.id.screen, CartFragment()).addToBackStack(null).commit()
        }
    }

    private fun open(name: Int, price: Int) {
        val product = Intent(requireContext(), ProductActivity::class.java)
        startActivity(product.putExtra(ProductActivity.NAME, name).putExtra(ProductActivity.PRICE, price))
    }
}
