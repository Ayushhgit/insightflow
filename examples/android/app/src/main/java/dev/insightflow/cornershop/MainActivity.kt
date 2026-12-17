package dev.insightflow.cornershop

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity

/** Holds the screens Home and Cart, which are fragments. InsightFlow names them after their classes. */
class MainActivity : AppCompatActivity(R.layout.activity_main) {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            supportFragmentManager.beginTransaction().add(R.id.screen, HomeFragment()).commit()
        }
    }
}
