# ESP32 elevator LED

The existing RoboServe simulator can optionally publish elevator events over MQTT. The ESP32 subscribes to those events and lights its built-in LED while the elevator is being called or moving. No broker credentials are required to use the web simulation.

## Configure and upload

1. Install the Arduino IDE, the ESP32 board support package, **ArduinoJson 7.x**, and **PubSubClient**.
2. In `esp32/elevator_led`, copy `secrets.example.h` to `secrets.h` and fill in the Wi-Fi and EMQX MQTT username/password. The DigiCert Global Root G2 CA for the configured EMQX TLS endpoint is already included. The local `secrets.h` is ignored by Git.
3. If you change the web page's topic prefix, change `MQTT_TOPIC_PREFIX` in `secrets.h` to match it exactly. The defaults are `roboserve/elevator` and `q8d13186.ala.asia-southeast1.emqxsl.com`.
4. The sketch uses `LED_BUILTIN` when the selected board defines it. If not, define `ROBO_SERVE_LED_PIN` as that board's documented onboard LED GPIO in `secrets.h` or as a compiler define; it intentionally has no guessed GPIO fallback. The LED defaults to active-HIGH; define `ROBO_SERVE_LED_ACTIVE_HIGH` as `0` for active-LOW boards. Some ESP32 boards use a separately controlled RGB LED instead of a simple built-in GPIO LED.
5. Open `elevator_led.ino` in Arduino IDE, select your ESP32 board and serial port, and upload. The sketch uses TLS on MQTT port **8883** and validates the broker certificate; do not replace this with an insecure TLS mode. Open Serial Monitor at 115200 baud for the LED GPIO and MQTT connection result.
6. Open the [RoboServe page](https://phuocnpn791258-cpu.github.io/roboserve-food-delivery-simulator/) over HTTPS (or serve it locally over HTTPS), enter the same MQTT username/password and topic prefix, then select **Kết nối**. Username and password are required. The browser uses secure MQTT-over-WebSocket at `wss://q8d13186.ala.asia-southeast1.emqxsl.com:8084/mqtt`. The broker account must be allowed to publish/subscribe to the topics below.

The LED is initialized off, turns on when the robot calls the elevator, and remains on through elevator stops until the robot exits the elevator. It then turns off. The browser sends a heartbeat every 5 seconds while the elevator task is active; the ESP32 also turns the LED off on Wi-Fi/MQTT disconnect or after 20 seconds without a heartbeat. The ESP32 publishes its online/LED status as a retained message so the page can show whether the device is connected.

## MQTT topics and payloads

With the default prefix, the browser publishes non-retained JSON to `roboserve/elevator/state`:

```json
{"state":"moving","event":"call","floor":1,"from":1,"to":4,"destination":1,"order":1,"led":true}
```

The `led` field controls the onboard LED independently of elevator motion: it is `true` from the call through intermediate stops and becomes `false` at `event:"exited"` when the robot leaves the elevator. `state` reports whether the elevator is moving or idle, and `event` identifies calls, movement, arrivals, heartbeats, and exits. Completion, stop, reset, and browser disconnect also send `led:false`. Older messages without `led` remain supported: the ESP32 treats `state:"moving"` as LED on.

The ESP32 publishes retained status to `roboserve/elevator/device/status`, for example `{"online":true,"led":true}`. MQTT Last Will publishes `{"online":false,"led":false}` if the ESP32 disconnects unexpectedly.

Use separate MQTT credentials for the page and ESP32 if the broker supports it. Keep credentials only in the ignored local `secrets.h` and in the page's runtime form; they are not saved by the web page or included in the repository. The embedded DigiCert root certificate is public trust material, not a secret.

The LED cannot respond until the sketch has been uploaded to the board, the page has valid MQTT credentials and is connected, and the deployed website contains this MQTT-enabled version. This worktree change does not itself deploy the GitHub Pages site.
