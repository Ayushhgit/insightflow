# App SDK end-to-end test

Every app SDK ships the same small example app, **Corner Shop**, and passes the same test: the app runs on a real device or
simulator, a script plays the scenario below, the SDK uploads to a real InsightFlow server, and `app.spec.ts` checks what
arrived with the dashboard's own engine. Nothing is mocked.

```bash
npx --prefix app cf dev -- --port 5190 --strictPort      # the server (or set APP_URL)
node e2e/apps/setup.mjs --device-host http://10.0.2.2:5190 # account + app project; prints IF_KEY and IF_HOST
#   build and run the example app with IF_KEY and IF_HOST, play the scenario
cd e2e && IF_PLATFORM=android IF_FRAMEWORK=flutter npx playwright test -c playwright.apps.config.ts
```

On an iPhone simulator, `bash e2e/apps/ci-ios.sh <path to the .app> <name>` installs any app and plays the scenario with
the UI test in `ios/` (it needs a Mac with Xcode; it fetches XcodeGen when it is missing). The test finds things by their
accessibility identifier (`testID` in React Native) or, in web pages and Flutter, by their text. On Android,
`drive-android.mjs` does the same with adb.

`node e2e/apps/play-node.mjs` plays the scenario without a device (run the spec with `IF_PLATFORM=windows IF_FRAMEWORK=node
IF_PICTURES=none IF_DISPLAY=0`, or the platform you are on).

| variable | meaning | default |
|---|---|---|
| `IF_PLATFORM` | `android`, `ios`, `windows`, … | `android` |
| `IF_FRAMEWORK` | the SDK's `fw` value | `android` |
| `IF_PICTURES` | `image`, `elements` or `none` | `image` |
| `IF_SCREENS` | names of the three screens, in order home, product, cart; for web pages their paths without the first slash | `Home,Product,Cart` |
| `IF_APP_ID` | bundle id | `dev.insightflow.cornershop` |

From the Android emulator the host machine is `10.0.2.2`; from the iOS simulator it is `localhost`. Pictures and dashboard
screenshots land in `e2e/test-results/app-pictures/`.

## Corner Shop

App id `dev.insightflow.cornershop`, version `1.2.3`, build `45`. The key and host are passed in at build or launch time.

| screen | contents |
|---|---|
| Home | title "Corner Shop"; the line "Loyalty card 4921 8830 1177" inside a **masked** view; a row "Filter coffee" with "₹180" (id `product-filter-coffee`) that opens Product; a row "Masala chai" with "₹120" (`product-masala-chai`); a button "Cart" (`open-cart`) that opens Cart |
| Product | "Filter coffee", "₹180"; a button "Add to cart" (`add-to-cart`) that updates the line "In cart: 0"; a button "Size guide" (`size-guide`) that does nothing |
| Cart | a text input "Coupon code" (`coupon`); a button "Checkout" (`checkout`) that calls `track("checkout_started", {items: 1, total: 180, currency: "INR"})` and shows "Order placed"; a button "Sign in" (`sign-in`) that calls `identify("user-42", {plan: "pro"})`; a button "Break things" (`break-things`) that throws an uncaught error with the message "Cart total is not a number" |

Give it a few different colours and a picture or icon, so pictures of it show whether colours, text and images survive.

## Scenario

Wait for the screen to settle (about 1.5 seconds) after each step.

1. Start the app with no stored data. Home appears. Stay 3 seconds.
2. Tap "Filter coffee". Product appears. Stay 2 seconds.
3. Tap "Add to cart".
4. Tap "Size guide" four times, less than 250 ms apart.
5. Go back. Home appears.
6. Tap "Cart". Cart appears.
7. Type `SECRET123` into the coupon field and close the keyboard.
8. Tap "Checkout", then "Sign in".
9. Send the app to the background for 6 seconds, then bring it back. Cart is still open.
10. Tap "Break things". (Where an uncaught error ends the process, it ends here.)
11. Make sure the process is dead, then start the app again. Home appears. Stay 2 seconds.
12. Send the app to the background.

## What has to come out

One visitor and one session with two cold starts and one return from the background; screens Home, Product, Home, Cart, Home;
time on each screen, without the 6 seconds away; one tap labelled "Add to cart", four labelled "Size guide" and one rage tap;
the custom event with its properties; the user id; the error; no trace of `SECRET123` or the loyalty card number in events or
pictures; pictures of all three screens.
