package dev.insightflow;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/** What is taken out of labels, links and screen names. */
public class RedactTest {
  private static final String TOKEN = "eyJhbGciOiJIUzI1NiJ9abc";

  @Test
  public void labelsAreOneShortLine() {
    assertEquals("Add to cart", Redact.label("  Add\n to   cart "));
    assertEquals("", Redact.label(null));
    StringBuilder text = new StringBuilder();
    for (int i = 0; i < 20; i++) text.append("word ");
    assertEquals(60, Redact.label(text).length());
  }

  @Test
  public void labelsHaveNoAddressesAndNoLongNumbers() {
    assertEquals("Signed in as [email]", Redact.label("Signed in as maya.k@example.co.in"));
    assertEquals("Order [number]", Redact.label("Order 123456"));
    assertEquals("Order 12345", Redact.label("Order 12345"));
    assertEquals("₹1,250.00", Redact.label("₹1,250.00"));
  }

  @Test
  public void cuttingNeverLeavesHalfACharacter() {
    assertEquals("ab", Redact.cut("ab😀", 3));
    assertEquals("ab😀", Redact.cut("ab😀c", 4));
  }

  @Test
  public void linksKeepOnlyTheCampaign() {
    assertEquals("https://shop.example/sale?utm_source=mail&utm_campaign=diwali",
        Redact.link("https://shop.example/sale?utm_source=mail&token=abc&utm_campaign=diwali#access_token=xyz"));
    assertEquals("https://shop.example/sale", Redact.link("https://shop.example/sale?email=maya%40example.com"));
    assertEquals("https://shop.example/", Redact.link("https://maya:secret@shop.example/#/reset/abc"));
  }

  @Test
  public void longPathSegmentsWithDigitsAreTokens() {
    assertEquals("https://shop.example/login/[redacted]/confirm", Redact.link("https://shop.example/login/" + TOKEN + "/confirm"));
    assertEquals("https://shop.example/a-very-long-but-harmless-title",
        Redact.link("https://shop.example/a-very-long-but-harmless-title"));
    assertEquals("https://shop.example/order/1234567890123456789", Redact.link("https://shop.example/order/1234567890123456789"));
    assertEquals("shop://[redacted]/x", Redact.link("shop://" + TOKEN + "/x"));
    assertEquals("https://a1b2c3d4e5f6a7b8c9d0.ngrok.app/x", Redact.link("https://a1b2c3d4e5f6a7b8c9d0.ngrok.app/x"));
  }

  @Test
  public void addressesThatAreNotPlacesAreHidden() {
    assertEquals("mailto:[redacted]", Redact.link("mailto:maya@example.com"));
    assertEquals("tel:[redacted]", Redact.link("tel:+911234567890"));
    assertEquals("content:[redacted]", Redact.link("content://com.android.contacts/data/17"));
    assertEquals("android-app://com.whatsapp", Redact.link("android-app://com.whatsapp"));
    assertNull(Redact.link("not a link"));
    assertNull(Redact.link(null));
  }

  @Test
  public void onlyCampaignParametersCount() {
    assertEquals("utm_source=mail&UTM_medium=x", Redact.campaign("utm_source=mail&id=7&UTM_medium=x"));
    assertNull(Redact.campaign("id=7"));
    assertNull(Redact.campaign(null));
  }

  @Test
  public void screensAreAddresses() {
    assertEquals("app://com.example/Product%20details", Redact.screen("com.example", "Product details"));
    assertEquals("app://com.example/user/%5Bid%5D", Redact.screen("com.example", "/user/[id]"));
    assertEquals("app://com.example/", Redact.screen("com.example", ""));
    assertEquals("app://com.example/%E2%82%B9", Redact.screen("com.example", "₹"));
    assertEquals("app://com.example/reset/%5Bredacted%5D", Redact.screen("com.example", "reset/" + TOKEN));
  }
}
