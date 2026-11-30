#include <ArduinoJson.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

#include "secrets.h"

const char* MQTT_HOST = "q8d13186.ala.asia-southeast1.emqxsl.com";
const uint16_t MQTT_PORT = 8883;
const uint32_t WIFI_RETRY_MS = 10000;
const uint32_t MQTT_RETRY_MS = 5000;
const uint32_t MOTION_TIMEOUT_MS = 20000;
const uint8_t LED_ON_LEVEL = ELEVATOR_LED_ACTIVE_LEVEL;
const uint8_t LED_OFF_LEVEL = LED_ON_LEVEL == HIGH ? LOW : HIGH;

char stateTopic[96];
char deviceStatusTopic[112];
WiFiClientSecure secureClient;
PubSubClient mqttClient(secureClient);
uint32_t lastWifiAttempt = 0;
uint32_t lastMqttAttempt = 0;
uint32_t lastMotionCommand = 0;
bool elevatorLedOn = false;
bool hasMotionCommand = false;

void setElevatorLed(bool enabled) {
  if (elevatorLedOn == enabled) return;
  elevatorLedOn = enabled;
  digitalWrite(LED_BUILTIN, enabled ? LED_ON_LEVEL : LED_OFF_LEVEL);
  Serial.printf("Elevator LED %s on GPIO %d\n", enabled ? "ON" : "OFF", LED_BUILTIN);

  if (mqttClient.connected()) {
    char statusPayload[64];
    snprintf(statusPayload, sizeof(statusPayload),
      "{\"online\":true,\"led\":%s}", enabled ? "true" : "false");
    mqttClient.publish(deviceStatusTopic, statusPayload, true);
  }
}

void handleElevatorMessage(char* topic, byte* payload, unsigned int length) {
  if (strcmp(topic, stateTopic) != 0) return;

  JsonDocument message;
  if (deserializeJson(message, payload, length)) {
    setElevatorLed(false);
    hasMotionCommand = false;
    return;
  }

  const char* state = message["state"] | "";
  if (strcmp(state, "moving") == 0) {
    lastMotionCommand = millis();
    hasMotionCommand = true;
    setElevatorLed(true);
  } else {
    hasMotionCommand = false;
    setElevatorLed(false);
  }
}

void connectToMqtt() {
  const uint64_t chipId = ESP.getEfuseMac();
  char clientId[40];
  snprintf(clientId, sizeof(clientId), "roboserve-esp32-%04X%08X",
    static_cast<unsigned int>(static_cast<uint16_t>(chipId >> 32)),
    static_cast<unsigned int>(static_cast<uint32_t>(chipId)));

  const char* offlinePayload = "{\"online\":false,\"led\":false}";
  if (!mqttClient.connect(clientId, MQTT_USERNAME, MQTT_PASSWORD,
      deviceStatusTopic, 1, true, offlinePayload)) {
    Serial.printf("MQTT connect failed (state %d)\n", mqttClient.state());
    return;
  }

  Serial.println("MQTT connected; subscribed to elevator state");
  mqttClient.publish(deviceStatusTopic, "{\"online\":true,\"led\":false}", true);
  mqttClient.subscribe(stateTopic, 1);
}

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LED_OFF_LEVEL);
  snprintf(stateTopic, sizeof(stateTopic), "%s/state", MQTT_TOPIC_PREFIX);
  snprintf(deviceStatusTopic, sizeof(deviceStatusTopic), "%s/device/status", MQTT_TOPIC_PREFIX);

  Serial.begin(115200);
  Serial.printf("Elevator LED uses GPIO %d (active level %s)\n",
    LED_BUILTIN, LED_ON_LEVEL == HIGH ? "HIGH" : "LOW");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  lastWifiAttempt = millis();

  secureClient.setCACert(MQTT_CA_CERT);
  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setCallback(handleElevatorMessage);
  mqttClient.setKeepAlive(15);
  mqttClient.setSocketTimeout(5);
}

void loop() {
  const uint32_t now = millis();

  if (WiFi.status() != WL_CONNECTED) {
    setElevatorLed(false);
    if (static_cast<uint32_t>(now - lastWifiAttempt) >= WIFI_RETRY_MS) {
      lastWifiAttempt = now;
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }
    delay(10);
    return;
  }

  if (!mqttClient.connected()) {
    setElevatorLed(false);
    hasMotionCommand = false;
    if (static_cast<uint32_t>(now - lastMqttAttempt) >= MQTT_RETRY_MS) {
      lastMqttAttempt = now;
      connectToMqtt();
    }
  } else {
    mqttClient.loop();
  }

  if (hasMotionCommand
      && static_cast<uint32_t>(now - lastMotionCommand) >= MOTION_TIMEOUT_MS) {
    hasMotionCommand = false;
    setElevatorLed(false);
  }
  delay(10);
}
