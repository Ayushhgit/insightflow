package dev.insightflow.cornershop;

import android.os.Bundle;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;

/** One product: an activity of its own, in Java. "Size guide" does nothing, which annoys people; InsightFlow notices. */
public class ProductActivity extends AppCompatActivity {
  static final String NAME = "name";
  static final String PRICE = "price";

  private int inCart;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    setContentView(R.layout.activity_product);
    this.<TextView>findViewById(R.id.name).setText(getIntent().getIntExtra(NAME, R.string.filter_coffee));
    this.<TextView>findViewById(R.id.price).setText(getIntent().getIntExtra(PRICE, R.string.filter_coffee_price));
    TextView line = findViewById(R.id.in_cart);
    line.setText(getString(R.string.in_cart, inCart));
    findViewById(R.id.add_to_cart).setOnClickListener(button -> line.setText(getString(R.string.in_cart, ++inCart)));
  }
}
