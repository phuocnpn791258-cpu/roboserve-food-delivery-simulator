# ESP32 elevator LED

The existing RoboServe simulator can optionally publish elevator events over MQTT. The ESP32 subscribes to those events and lights its built-in LED while the elevator is being called or moving. No broker credentials are required to use the web simulation.

## Configure and upload

1. Install the Arduino IDE, the ESP32 board support package, **ArduinoJson 7.x**, and **PubSubClient**.
2. In `esp32/elevator_led`, copy `secrets.example.h` to `secrets.h` and fill in the Wi-Fi and EMQX MQTT username/password. The DigiCert Global Root G2 CA for the configured EMQX TLS endpoint is already included. The local `secrets.h` is ignored by Git.
3. If you change the web page's topic prefix, change `MQTT_TOPIC_PREFIX` in `secrets.h` to match it exactly. The defaults are `roboserve/elevator` and `q8d13186.ala.asia-southeast1.emqxsl.com`.
4. The sketch uses `LED_BUILTIN` when the selected board defines it. If not, define `ROBO_SERVE_LED_PIN` as that board's documented onboard LED GPIO in `secrets.h` or as a compiler define; it intentionally has no guessed GPIO fallback. The LED defaults to active-HIGH; define `ROBO_SERVE_LED_ACTIVE_HIGH` as `0` for active-LOW boards. Some ESP32 boards use a separately controlled RGB LED instead of a simple built-in GPIO LED.
5. Open `elevator_led.ino` in Arduino IDE, select your ESP32 board and serial port, and upload. The sketch uses TLS on MQTT port **8883** and validates the broker certificate; do not replace this with an insecure TLS mode. Open Serial Monitor at 115200 baud for the LED GPIO and MQTT connection result.
6. Open the [RoboServe page](https://phuocnpn791258-cpu.github.io/roboserve-food-delivery-simulator/) over HTTPS (or serve it locally over HTTPS), enter the same MQTT username/password and topic prefix, then select **Kết nối**. Username and password are required. The browser uses secure MQTT-over-WebSocket at `wss://q8d13186.ala.asia-southeast1.emqxsl.com:8084/mqtt`. The broker account must be allowed to publish/subscribe to the topics below.

The LED is initialized off and turns off on Wi-Fi/MQTT disconnect or after 20 seconds without a motion heartbeat. The browser sends a heartbeat every 5 seconds during a simulated elevator ride. The ESP32 publishes its online/LED status as a retained message so the page can show whether the device is connected.

## MQTT topics and payloads

With the default prefix, the browser publishes non-retained JSON to `roboserve/elevator/state`:

```json
{"state":"moving","event":"call","floor":1,"from":1,"to":4,"destination":1,"order":1}
```

`state` is `moving` for calls, elevator travel, and heartbeats; the message has the matching `event` (`call`, `moving`, or `heartbeat`). On arrival, completion, stop, reset, browser disconnect, and browser connection while idle, it publishes `state:"idle"` with an event such as `arrived`, `completed`, `stopped`, `reset`, `disconnected`, or `connected`. The ESP32 turns the LED on only for `state:"moving"`; any idle or malformed state turns it off.

The ESP32 publishes retained status to `roboserve/elevator/device/status`, for example `{"online":true,"led":true}`. MQTT Last Will publishes `{"online":false,"led":false}` if the ESP32 disconnects unexpectedly.

Use separate MQTT credentials for the page and ESP32 if the broker supports it. Keep credentials only in the ignored local `secrets.h` and in the page's runtime form; they are not saved by the web page or included in the repository. The embedded DigiCert root certificate is public trust material, not a secret.

The LED cannot respond until the sketch has been uploaded to the board, the page has valid MQTT credentials and is connected, and the deployed website contains this MQTT-enabled version. This worktree change does not itself deploy the GitHub Pages site.
