const elevatorCar = document.querySelector("#elevatorCar");
const elevatorFloorReadout = document.querySelector("#elevatorFloorReadout");
const robotInCar = document.querySelector("#robotInCar");
const passengerInCar = document.querySelector("#passengerInCar");
const passengerCountInCar = document.querySelector("#passengerCountInCar");
const dispatchButton = document.querySelector("#dispatchBtn");
const stopButton = document.querySelector("#stopBtn");
const resetButton = document.querySelector("#resetBtn");
const continuousMode = document.querySelector("#continuousMode");
const mqttForm = document.querySelector("#mqttForm");
const mqttUrlInput = document.querySelector("#mqttUrl");
const mqttUsernameInput = document.querySelector("#mqttUsername");
const mqttPasswordInput = document.querySelector("#mqttPassword");
const mqttTopicPrefixInput = document.querySelector("#mqttTopicPrefix");
const mqttConnectButton = document.querySelector("#mqttConnectBtn");
const mqttDisconnectButton = document.querySelector("#mqttDisconnectBtn");
const mqttConnectionStatus = document.querySelector("#mqttConnectionStatus");
const mqttDeviceStatus = document.querySelector("#mqttDeviceStatus");
const mqttEventStatus = document.querySelector("#mqttEventStatus");
const systemStatus = document.querySelector("#systemStatus");
const statusText = document.querySelector("#statusText");
const activityMessage = document.querySelector("#activityMessage");
const activityFooter = document.querySelector(".activity-footer");
const elevatorMessage = document.querySelector("#elevatorMessage");
const elevatorDetail = document.querySelector("#elevatorDetail");
const routeDestination = document.querySelector("#routeDestination");
const robotLocation = document.querySelector("#robotLocation");
const elapsedTime = document.querySelector("#elapsedTime");
const orderId = document.querySelector("#orderId");
const deliveryCount = document.querySelector("#deliveryCount");
const cargoCard = document.querySelector("#cargoCard");
const cargoStatus = document.querySelector("#cargoStatus");
const cargoDetail = document.querySelector("#cargoDetail");
const passengerCard = document.querySelector("#passengerCard");
const passengerStatus = document.querySelector("#passengerStatus");
const passengerDetail = document.querySelector("#passengerDetail");
const capacityReadout = document.querySelector("#capacityReadout");
const pickupChecklist = document.querySelector("#pickupChecklist");
const mapFloorLabel = document.querySelector("#mapFloorLabel");
const mapRobot = document.querySelector("#mapRobot");
const mapRouteBase = document.querySelector("#mapRouteBase");
const mapRouteProgress = document.querySelector("#mapRouteProgress");
const mapRouteHint = document.querySelector("#mapRouteHint");
const pickupChecks = [...document.querySelectorAll(".pickup-check")];
const stepElements = [...document.querySelectorAll(".journey-step")];
const tableOptions = [...document.querySelectorAll(".table-option")];
const mapTables = [...document.querySelectorAll(".map-table")];
const allTableControls = [...tableOptions, ...mapTables];
const kitchenRobotMarker = document.querySelector("#robotMarker4");

const ELEVATOR_CAPACITY = 4;
const ROBOT_CAPACITY = 2;
const FLOOR_TRAVEL_MS = 3000;
const WALK_SPEED_UNITS_PER_SECOND = 36;
const PICKUP_MS = 4400;
const PASSENGER_DWELL_MS = 1900;
const HANDOFF_MS = 1700;
const CUSTOMER_CONFIRM_MS = 1300;
const MQTT_HEARTBEAT_MS = 5000;
const MENU = [
  "Cơm gà và trà chanh",
  "Phở bò và trà đá",
  "Bún chả và nước cam",
  "Cơm tấm và sữa đậu nành"
];

let elevatorFloor = 1;
let robotFloor = 4;
let destinationFloor = 1;
let destinationTable = "01";
let passengersInCar = 0;
let waitingPassengers = { 1: 0, 2: 0, 3: 0 };
let stages = [];
let stageIndex = -1;
let stageStart = 0;
let stageDuration = 0;
let stageFromFloor = 1;
let animationFrame = null;
let continuousTimer = null;
let startedAt = 0;
let completedOrders = 0;
let orderNumber = 0;
let running = false;
let continuousActive = false;
let currentMeal = "";
let mapRouteLength = 0;
let mqttClient = null;
let mqttTopicPrefix = "roboserve/elevator";
let elevatorHeartbeatTimer = null;
let elevatorLedRequested = false;

function formatClock(milliseconds) {
  const totalSeconds = Math.floor(milliseconds / 1000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function setSystemState(state, label) {
  systemStatus.dataset.state = state;
  statusText.textContent = label;
}

function setMqttConnectionState(state, label) {
  mqttConnectionStatus.dataset.state = state;
  mqttConnectionStatus.textContent = label;
}

function mqttTopic(suffix) {
  return `${mqttTopicPrefix}/${suffix}`;
}

function publishElevatorState(state, event, stage = stages[stageIndex]) {
  if (state === "moving" || event === "call") {
    elevatorLedRequested = true;
  } else if (["exited", "completed", "stopped", "reset", "disconnected"].includes(event)) {
    elevatorLedRequested = false;
  }

  if (!elevatorLedRequested && elevatorHeartbeatTimer !== null) {
    window.clearInterval(elevatorHeartbeatTimer);
    elevatorHeartbeatTimer = null;
  }
  if (elevatorLedRequested && elevatorHeartbeatTimer === null) {
    elevatorHeartbeatTimer = window.setInterval(() => {
      if (mqttClient?.connected) {
        const currentState = stages[stageIndex]?.type === "move" ? "moving" : "idle";
        publishElevatorState(currentState, "heartbeat", stages[stageIndex]);
      }
    }, MQTT_HEARTBEAT_MS);
  }

  const isConnected = mqttClient?.connected === true;
  if (!isConnected) {
    mqttEventStatus.dataset.state = "";
    mqttEventStatus.textContent = "MQTT chưa kết nối · mô phỏng vẫn tiếp tục.";
    return false;
  }

  const payload = {
    state,
    event,
    floor: Math.round(elevatorFloor),
    from: Math.round(elevatorFloor),
    to: stage?.type === "move" ? stage.to : Math.round(elevatorFloor),
    destination: destinationFloor,
    order: orderNumber,
    led: elevatorLedRequested
  };
  mqttClient.publish(mqttTopic("state"), JSON.stringify(payload), { qos: 0, retain: false }, (error) => {
    if (event === "heartbeat") return;
    if (error) {
      mqttEventStatus.dataset.state = "error";
      mqttEventStatus.textContent = `Không gửi được sự kiện "${event}": ${error.message}`;
      return;
    }
    mqttEventStatus.dataset.state = "published";
    mqttEventStatus.textContent = `Đã gửi "${event}" · thang máy ${state === "moving" ? "đang chạy" : "đã dừng"}.`;
  });

  return true;
}

function updateMqttDeviceStatus(message) {
  try {
    const status = JSON.parse(message.toString());
    if (status.online !== true) {
      mqttDeviceStatus.dataset.state = "offline";
      mqttDeviceStatus.textContent = "ESP32: ngoại tuyến";
      return;
    }
    mqttDeviceStatus.dataset.state = "online";
    mqttDeviceStatus.textContent = `ESP32: trực tuyến · LED ${status.led === true ? "sáng" : "tắt"}`;
  } catch {
    mqttDeviceStatus.dataset.state = "unknown";
    mqttDeviceStatus.textContent = "ESP32: nhận trạng thái không hợp lệ";
  }
}

function connectMqtt(event) {
  event.preventDefault();
  if (typeof window.mqtt?.connect !== "function") {
    setMqttConnectionState("error", "Thư viện MQTT lỗi");
    mqttEventStatus.dataset.state = "error";
    mqttEventStatus.textContent = "Không tải được thư viện MQTT.js; mô phỏng vẫn hoạt động.";
    return;
  }

  const brokerUrl = mqttUrlInput.value.trim();
  const topicPrefix = mqttTopicPrefixInput.value.trim().replace(/^\/+|\/+$/g, "");
  let broker;
  try {
    broker = new URL(brokerUrl);
  } catch {
    setMqttConnectionState("error", "Broker không hợp lệ");
    return;
  }
  if (broker.protocol !== "wss:" || !broker.hostname || !/^[A-Za-z0-9/_-]+$/.test(topicPrefix)) {
    setMqttConnectionState("error", "Cấu hình không hợp lệ");
    return;
  }

  if (mqttClient) mqttClient.end(true);
  mqttTopicPrefix = topicPrefix;
  mqttDeviceStatus.dataset.state = "unknown";
  mqttDeviceStatus.textContent = "ESP32: đang chờ trạng thái";
  setMqttConnectionState("connecting", "Đang kết nối");
  mqttConnectButton.disabled = true;
  mqttDisconnectButton.disabled = false;
  const options = {
    clientId: `roboserve-web-${Math.random().toString(16).slice(2, 10)}`,
    clean: true,
    connectTimeout: 8000,
    reconnectPeriod: 3000
  };
  if (mqttUsernameInput.value) options.username = mqttUsernameInput.value;
  if (mqttPasswordInput.value) options.password = mqttPasswordInput.value;

  const client = window.mqtt.connect(brokerUrl, options);
  mqttClient = client;
  client.on("connect", () => {
    if (mqttClient !== client) return;
    setMqttConnectionState("connected", "Đã kết nối");
    mqttConnectButton.disabled = true;
    client.subscribe(mqttTopic("device/status"), { qos: 0 }, (error) => {
      if (error) {
        mqttEventStatus.dataset.state = "error";
        mqttEventStatus.textContent = `Không theo dõi được ESP32: ${error.message}`;
      }
    });
    if (running && stages[stageIndex]?.type === "move") {
      publishElevatorState("moving", stageIndex === 0 ? "call" : "moving", stages[stageIndex]);
    } else {
      publishElevatorState("idle", "connected", stages[stageIndex]);
    }
  });
  client.on("message", (topic, message) => {
    if (mqttClient !== client) return;
    if (topic === mqttTopic("device/status")) updateMqttDeviceStatus(message);
  });
  client.on("reconnect", () => {
    if (mqttClient === client) setMqttConnectionState("reconnecting", "Đang kết nối lại");
  });
  client.on("offline", () => {
    if (mqttClient !== client) return;
    setMqttConnectionState("reconnecting", "Mất mạng · đang thử lại");
    mqttDeviceStatus.dataset.state = "unknown";
    mqttDeviceStatus.textContent = "ESP32: trạng thái không khả dụng";
  });
  client.on("close", () => {
    if (mqttClient !== client) return;
    setMqttConnectionState("disconnected", "Đã ngắt kết nối");
    mqttConnectButton.disabled = false;
    mqttDisconnectButton.disabled = true;
    mqttDeviceStatus.dataset.state = "unknown";
    mqttDeviceStatus.textContent = "ESP32: trạng thái không khả dụng";
  });
  client.on("error", (error) => {
    if (mqttClient !== client) return;
    setMqttConnectionState("error", "Lỗi MQTT");
    mqttEventStatus.dataset.state = "error";
    mqttEventStatus.textContent = `MQTT: ${error.message}`;
  });
}

function disconnectMqtt() {
  if (!mqttClient) return;
  publishElevatorState("idle", "disconnected");
  const client = mqttClient;
  mqttClient = null;
  client.end(false);
  setMqttConnectionState("disconnected", "Đã ngắt kết nối");
  mqttConnectButton.disabled = false;
  mqttDisconnectButton.disabled = true;
  mqttDeviceStatus.dataset.state = "unknown";
  mqttDeviceStatus.textContent = "ESP32: trạng thái không khả dụng";
}

function setCargoState(state, title, detail) {
  cargoCard.dataset.state = state;
  cargoStatus.textContent = title;
  cargoDetail.textContent = detail;
}

function updatePassengerDisplay(state, title, detail) {
  passengerCard.dataset.state = state;
  passengerStatus.textContent = title;
  passengerDetail.textContent = detail;
  const robotOccupancy = robotFloor === null ? ROBOT_CAPACITY : 0;
  capacityReadout.textContent = `${passengersInCar + robotOccupancy}/${ELEVATOR_CAPACITY}`;
  passengerCountInCar.textContent = String(passengersInCar);
  passengerInCar.hidden = passengersInCar === 0;
  [1, 2, 3].forEach((floor) => {
    const badge = document.querySelector(`#waitingFloor${floor}`);
    badge.hidden = waitingPassengers[floor] === 0;
    badge.querySelector("b").textContent = String(waitingPassengers[floor]);
  });
}

function renderPosition() {
  elevatorCar.style.setProperty("--floor", String(elevatorFloor));
  elevatorFloorReadout.textContent = String(Math.round(elevatorFloor));
  robotInCar.hidden = robotFloor !== null;
  kitchenRobotMarker.classList.toggle("visible", robotFloor === 4);

  tableOptions.forEach((table) => {
    const isRobotAtTable = robotFloor !== null
      && Number(table.dataset.floor) === robotFloor
      && table.dataset.floor === String(destinationFloor)
      && table.dataset.table === destinationTable
      && ["handoff", "customer-confirm"].includes(stages[stageIndex]?.type);
    table.querySelector(".table-robot").hidden = !isRobotAtTable;
  });
  const stageType = stages[stageIndex]?.type;
  const showMapRobot = robotFloor === destinationFloor
    && ["walk", "handoff", "customer-confirm"].includes(stageType);
  mapRobot.hidden = !showMapRobot;
  if (showMapRobot && stageType !== "walk") updateMapProgress(1);

  robotLocation.textContent = robotFloor === null
    ? `Trong thang · Tầng ${Math.round(elevatorFloor)}`
    : robotFloor === 4 ? "Bếp · Tầng 4" : `Tầng ${robotFloor} · Bàn ${destinationTable}`;
  if (!running) elevatorMessage.textContent = `Thang máy đang chờ ở tầng ${Math.round(elevatorFloor)}`;
  if (!["passenger-stop", "passenger-drop"].includes(stages[stageIndex]?.type)) {
    updatePassengerDisplay(
      passengersInCar > 0 ? "boarding" : "idle",
      passengersInCar > 0 ? `Có ${passengersInCar} khách trong thang máy` : "Thang máy trống",
      `${passengersInCar + (robotFloor === null ? ROBOT_CAPACITY : 0)}/${ELEVATOR_CAPACITY} chỗ đang dùng · Robot cần ${ROBOT_CAPACITY} chỗ`
    );
  }
}

function updateMapRoute() {
  const x = destinationTable === "02" ? 332 : 280;
  const y = destinationTable === "01" ? 45 : destinationTable === "02" ? 90 : 135;
  const path = `M38 90 H112 V${y} H${x}`;
  mapRouteBase.setAttribute("d", path);
  mapRouteProgress.setAttribute("d", path);
  mapRouteLength = mapRouteBase.getTotalLength();
  mapRouteProgress.style.strokeDasharray = String(mapRouteLength);
  mapRouteProgress.style.strokeDashoffset = String(mapRouteLength);
  mapFloorLabel.textContent = `TẦNG ${destinationFloor}`;
  mapRouteHint.textContent = `Lối đi đến bàn ${destinationTable}`;
  mapTables.forEach((table) => {
    table.dataset.floor = String(destinationFloor);
    table.setAttribute("aria-label", `Chọn bàn ${table.dataset.table} tầng ${destinationFloor}`);
    const selected = table.dataset.table === destinationTable;
    table.classList.toggle("selected", selected);
    table.setAttribute("aria-pressed", String(selected));
  });
  updateMapProgress(0);
}

function updateMapProgress(progress) {
  if (!mapRouteLength) return;
  const length = mapRouteLength * progress;
  const point = mapRouteBase.getPointAtLength(length);
  mapRouteProgress.style.strokeDashoffset = String(mapRouteLength - length);
  mapRobot.style.left = `${(point.x / 400) * 100}%`;
  mapRobot.style.top = `${(point.y / 180) * 100}%`;
}

function updateSelectedTable(floor, tableNumber) {
  destinationFloor = Number(floor);
  destinationTable = tableNumber;
  allTableControls.forEach((table) => {
    const selected = Number(table.dataset.floor) === destinationFloor && table.dataset.table === destinationTable;
    table.classList.toggle("selected", selected);
    table.setAttribute("aria-pressed", String(selected));
  });
  routeDestination.textContent = `Tầng ${destinationFloor} · Bàn ${destinationTable}`;
  updateMapRoute();
  renderPosition();
}

function setStageProgress(index) {
  stepElements.forEach((step, stepIndex) => {
    step.dataset.state = stepIndex < index ? "done" : stepIndex === index ? "active" : "";
  });
}

function updatePickupChecklist(progress) {
  const activeCheck = Math.min(Math.floor(progress * pickupChecks.length), pickupChecks.length - 1);
  pickupChecks.forEach((check, index) => {
    check.dataset.state = index < activeCheck ? "done" : index === activeCheck ? "active" : "";
  });

  if (progress < .24) {
    activityMessage.textContent = `Bếp chuẩn bị ${currentMeal} cho đơn #${String(orderNumber).padStart(3, "0")}.`;
    setCargoState("empty", "Bếp đang chuẩn bị món", currentMeal);
  } else if (progress < .49) {
    activityMessage.textContent = "Đầu bếp đặt khay món đã niêm phong vào trạm nhận của robot.";
    setCargoState("empty", "Đang đặt món vào khoang", "Khay món được đặt đúng vị trí");
  } else if (progress < .74) {
    activityMessage.textContent = "Robot quét mã đơn và đối chiếu món ăn với phiếu đặt.";
    setCargoState("empty", "Robot đang kiểm tra đơn", `Đối chiếu: ${currentMeal}`);
  } else if (progress < 1) {
    activityMessage.textContent = "Cảm biến xác nhận đúng món, khay đã vào khoang và cửa đang khóa.";
    setCargoState("empty", "Đang xác nhận khoang chứa", "Cảm biến và khóa an toàn hoạt động");
  } else {
    pickupChecks.forEach((check) => { check.dataset.state = "done"; });
    activityMessage.textContent = "Robot xác nhận đã nhận đủ món và khóa khoang an toàn.";
    setCargoState("loaded", "Robot đã nhận món", `${currentMeal} · Đơn #${String(orderNumber).padStart(3, "0")}`);
  }
}

function preparePassengerStop() {
  const floor = 3;
  waitingPassengers[floor] = Math.max(waitingPassengers[floor], 3);
  const availableSeats = ELEVATOR_CAPACITY - ROBOT_CAPACITY - passengersInCar;
  const boardingCount = Math.min(waitingPassengers[floor], Math.max(availableSeats, 0));
  passengersInCar += boardingCount;
  waitingPassengers[floor] -= boardingCount;

  if (boardingCount > 0 && waitingPassengers[floor] > 0) {
    activityMessage.textContent = `Dạ, thang máy còn ${availableSeats} chỗ, xin mời ${boardingCount} quý khách vào. Thang đã đủ chỗ, ${waitingPassengers[floor]} khách vui lòng chờ chuyến sau ạ.`;
    updatePassengerDisplay(
      "waiting",
      "Đã đủ chỗ · Có khách chờ chuyến sau",
      `Mời ${boardingCount} khách vào · Còn ${waitingPassengers[floor]} khách chờ tầng 3`
    );
  } else if (boardingCount > 0) {
    activityMessage.textContent = `Dạ, thang máy còn ${availableSeats} chỗ trống, xin mời ${boardingCount} quý khách vào ạ.`;
    updatePassengerDisplay(
      "boarding",
      `${boardingCount} khách đã vào thang máy`,
      `Còn ${ELEVATOR_CAPACITY - passengersInCar - ROBOT_CAPACITY} chỗ · Khách chờ tầng 3: ${waitingPassengers[floor]}`
    );
  } else {
    activityMessage.textContent = "Thang máy đã đủ chỗ. Dạ quý khách vui lòng chờ chuyến sau ạ.";
    updatePassengerDisplay("full", "Thang máy đã đủ chỗ", `Khách chờ tầng 3: ${waitingPassengers[floor]} · Xin chờ chuyến sau`);
  }
}

function setStage(index, timestamp) {
  stageIndex = index;
  const stage = stages[index];
  if (!stage) {
    finishOrder();
    return;
  }

  setStageProgress(stage.step);
  if (stage.message) activityMessage.textContent = stage.message;
  setSystemState(stage.state, stage.status);
  elevatorDetail.textContent = stage.elevatorDetail;
  if (stage.cargo) setCargoState(stage.cargo.state, stage.cargo.title, stage.cargo.detail);
  if (stage.type === "pickup") {
    pickupChecklist.hidden = false;
    pickupChecks.forEach((check) => { check.dataset.state = ""; });
  }
  if (stage.type === "passenger-stop") preparePassengerStop();
  if (stage.type === "passenger-drop") {
    const exitingPassengers = passengersInCar;
    passengersInCar = 0;
    activityMessage.textContent = exitingPassengers > 0
      ? `${exitingPassengers} quý khách đã xuống tại tầng ${destinationFloor}. Robot tiếp tục đến bàn giao món.`
      : `Thang máy đến tầng ${destinationFloor}. Robot chuẩn bị bàn giao món.`;
    updatePassengerDisplay("idle", "Khách đã xuống thang máy", `Thang máy còn ${ELEVATOR_CAPACITY - ROBOT_CAPACITY} chỗ cho robot`);
  }

  stageFromFloor = elevatorFloor;
  stageStart = timestamp;
  stageDuration = stage.type === "move"
    ? Math.max(500, Math.abs(stage.to - elevatorFloor) * FLOOR_TRAVEL_MS)
    : stage.type === "walk"
      ? Math.max(4500, (mapRouteLength / WALK_SPEED_UNITS_PER_SECOND) * 1000)
      : stage.duration;
  robotFloor = stage.robotFloor;
  if (stage.type === "walk") {
    mapRobot.hidden = false;
    updateMapProgress(0);
    publishElevatorState("idle", "exited", stage);
  }
  renderPosition();
  if (stage.type === "move") {
    elevatorMessage.textContent = stage.to > elevatorFloor
      ? `Thang máy đang đi lên tầng ${stage.to}`
      : `Thang máy đang đi xuống tầng ${stage.to}`;
    publishElevatorState("moving", stageIndex === 0 ? "call" : "moving", stage);
  } else {
    elevatorMessage.textContent = `Thang máy dừng tại tầng ${Math.round(elevatorFloor)}`;
  }
}

function nextContinuousTable() {
  const orderedTables = [...tableOptions].sort((a, b) => {
    const floorOrder = Number(a.dataset.floor) - Number(b.dataset.floor);
    return floorOrder || a.dataset.table.localeCompare(b.dataset.table);
  });
  const currentIndex = orderedTables.findIndex((table) =>
    Number(table.dataset.floor) === destinationFloor && table.dataset.table === destinationTable
  );
  const next = orderedTables[(currentIndex + 1) % orderedTables.length];
  updateSelectedTable(next.dataset.floor, next.dataset.table);
}

function finishOrder() {
  publishElevatorState("idle", "completed");
  running = false;
  animationFrame = null;
  elevatorFloor = 4;
  robotFloor = 4;
  passengersInCar = 0;
  renderPosition();
  setCargoState("empty", "Khoang chứa sẵn sàng", "Khách đã nhận món · Robot đã về bếp");
  setSystemState("ready", "Sẵn sàng");
  activityFooter.dataset.active = "false";
  activityMessage.textContent = `Cảm ơn quý khách đã chờ đợi, chúc quý khách ngon miệng ạ! Đơn tại tầng ${destinationFloor}, bàn ${destinationTable} đã hoàn tất.`;
  elevatorMessage.textContent = "Thang máy và robot đã về tầng 4";
  elevatorDetail.textContent = waitingPassengers[3] > 0
    ? `Còn ${waitingPassengers[3]} khách chờ tầng 3 chuyến tiếp theo`
    : "Robot sẵn sàng nhận đơn mới";
  completedOrders += 1;
  deliveryCount.textContent = String(completedOrders);
  elapsedTime.textContent = formatClock(performance.now() - startedAt);
  stepElements.forEach((step) => { step.dataset.state = "done"; });

  if (continuousActive && continuousMode.checked) {
    setSystemState("moving", "Đang chuẩn bị đơn tiếp");
    activityMessage.textContent = "Đơn đã hoàn tất. Robot sẽ tự nhận đơn tiếp theo trong giây lát.";
    dispatchButton.disabled = true;
    stopButton.disabled = false;
    allTableControls.forEach((table) => { table.disabled = true; });
    continuousTimer = window.setTimeout(() => {
      continuousTimer = null;
      if (!continuousActive || !continuousMode.checked) return;
      nextContinuousTable();
      startDelivery();
    }, 1400);
  } else {
    continuousActive = false;
    dispatchButton.disabled = false;
    stopButton.disabled = true;
    allTableControls.forEach((table) => { table.disabled = false; });
  }
}

function tick(timestamp) {
  if (!running) return;
  const stage = stages[stageIndex];
  const progress = Math.min((timestamp - stageStart) / stageDuration, 1);
  if (stage.type === "move") {
    elevatorFloor = stageFromFloor + (stage.to - stageFromFloor) * progress;
  }
  if (stage.type === "pickup") updatePickupChecklist(progress);
  if (stage.type === "walk") updateMapProgress(progress);
  renderPosition();
  elapsedTime.textContent = formatClock(timestamp - startedAt);

  if (progress >= 1) {
    if (stage.type === "move") {
      elevatorFloor = stage.to;
      publishElevatorState("idle", "arrived", stage);
    }
    setStage(stageIndex + 1, timestamp);
  }
  if (running) animationFrame = requestAnimationFrame(tick);
}

function startDelivery() {
  if (running) return;
  orderNumber += 1;
  currentMeal = MENU[(orderNumber - 1) % MENU.length];
  const passengerStopFloor = 3;
  stages = [
    {
      type: "move", to: 4, robotFloor: 4, step: 0, state: "moving", status: "Đang gọi thang",
      message: "Robot gọi thang máy lên tầng 4 để nhận món.",
      elevatorDetail: "Thang máy đang được gọi lên bếp"
    },
    {
      type: "pickup", duration: PICKUP_MS, robotFloor: 4, step: 1, state: "delivery", status: "Đang nhận món",
      message: "Bếp đang chuẩn bị món cho đơn hàng.",
      elevatorDetail: "Robot dừng tại bếp tầng 4 để nhận món"
    },
    {
      type: "move", to: passengerStopFloor, robotFloor: null, step: 2, state: "moving", status: "Đang vận chuyển",
      message: "Robot đã nhận món và đang đi thang máy đến bàn khách.",
      elevatorDetail: "Robot mang món trong khoang thang máy",
      cargo: { state: "loaded", title: "Món ăn đang được vận chuyển", detail: `${currentMeal} · Tầng ${destinationFloor}, bàn ${destinationTable}` }
    },
    {
      type: "passenger-stop", duration: PASSENGER_DWELL_MS, robotFloor: null, step: 2, state: "delivery", status: "Đón khách thang máy",
      elevatorDetail: "Mời khách vào nếu còn chỗ; khách còn lại chờ chuyến sau"
    },
    ...(destinationFloor < passengerStopFloor ? [{
      type: "move", to: destinationFloor, robotFloor: null, step: 2, state: "moving", status: "Đang vận chuyển",
      message: `Thang máy tiếp tục xuống tầng ${destinationFloor}, bàn ${destinationTable}.`,
      elevatorDetail: "Hành khách và robot đang đi đến tầng đã chọn",
      cargo: { state: "loaded", title: "Món ăn đang được vận chuyển", detail: `${currentMeal} · Tầng ${destinationFloor}, bàn ${destinationTable}` }
    }] : []),
    {
      type: "passenger-drop", duration: 850, robotFloor: null, step: 2, state: "delivery", status: "Khách xuống thang",
      elevatorDetail: "Hành khách đến tầng đã chọn và rời thang máy"
    },
    {
      type: "walk", robotFloor: destinationFloor, step: 3, state: "moving", status: "Robot đang đi chậm",
      message: `Robot rời thang máy và từ từ đi theo lối trên bản đồ đến bàn ${destinationTable}.`,
      elevatorDetail: `Thang máy dừng ở tầng ${destinationFloor}; robot đang đi đến bàn ${destinationTable}`
    },
    {
      type: "handoff", duration: HANDOFF_MS, robotFloor: destinationFloor, step: 3, state: "delivery", status: "Đang bàn giao",
      message: `Robot đến bàn ${destinationTable}, tầng ${destinationFloor}. Đang mở khoang và bàn giao ${currentMeal} cho khách.`,
      elevatorDetail: `Thang máy dừng ở tầng ${destinationFloor} trong lúc giao món`,
      cargo: { state: "loaded", title: "Đang bàn giao món ăn", detail: `${currentMeal} · Bàn ${destinationTable}` }
    },
    {
      type: "customer-confirm", duration: CUSTOMER_CONFIRM_MS, robotFloor: destinationFloor, step: 4, state: "delivery", status: "Khách nhận món",
      message: "Cảm ơn quý khách đã chờ đợi, chúc quý khách ngon miệng ạ! Khách vui lòng xác nhận đã nhận đủ món.",
      elevatorDetail: "Chờ khách xác nhận đã nhận món",
      cargo: { state: "received", title: "Khách đã nhận món", detail: "Đơn được xác nhận hoàn tất tại bàn" }
    },
    {
      type: "move", to: 4, robotFloor: null, step: 5, state: "moving", status: "Đang trở về",
      message: "Đơn hoàn tất. Robot quay lại thang máy và trở về bếp tầng 4.",
      elevatorDetail: "Robot trở về bếp để chờ đơn mới",
      cargo: { state: "empty", title: "Khoang robot đã trống", detail: "Món ăn đã được khách nhận" }
    }
  ];

  running = true;
  startedAt = performance.now();
  dispatchButton.disabled = true;
  stopButton.disabled = false;
  allTableControls.forEach((table) => { table.disabled = true; });
  pickupChecklist.hidden = true;
  activityFooter.dataset.active = "true";
  orderId.textContent = `ĐƠN #${String(orderNumber).padStart(3, "0")} · ${currentMeal.toUpperCase()} · TẦNG ${destinationFloor} · BÀN ${destinationTable}`;
  setStage(0, startedAt);
  animationFrame = requestAnimationFrame(tick);
}

function stopSimulation() {
  if (!running && continuousTimer === null) return;
  publishElevatorState("idle", "stopped");
  running = false;
  continuousActive = false;
  continuousMode.checked = false;
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  if (continuousTimer !== null) window.clearTimeout(continuousTimer);
  animationFrame = null;
  continuousTimer = null;
  setSystemState("stopped", "Đã dừng");
  activityFooter.dataset.active = "false";
  activityMessage.textContent = `Mô phỏng đã dừng giữa chặng tại tầng ${Math.round(elevatorFloor)}. Đặt lại để bắt đầu đơn mới.`;
  elevatorMessage.textContent = `Thang máy đang dừng ở tầng ${Math.round(elevatorFloor)}`;
  elevatorDetail.textContent = "Đơn chưa hoàn tất";
  dispatchButton.disabled = true;
  stopButton.disabled = true;
  elapsedTime.textContent = formatClock(performance.now() - startedAt);
}

function resetSimulation() {
  publishElevatorState("idle", "reset");
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  if (continuousTimer !== null) window.clearTimeout(continuousTimer);
  running = false;
  continuousActive = false;
  continuousTimer = null;
  animationFrame = null;
  elevatorFloor = 1;
  robotFloor = 4;
  passengersInCar = 0;
  waitingPassengers = { 1: 0, 2: 0, 3: 0 };
  stages = [];
  stageIndex = -1;
  continuousMode.checked = false;
  dispatchButton.disabled = false;
  stopButton.disabled = true;
  allTableControls.forEach((table) => { table.disabled = false; });
  pickupChecklist.hidden = true;
  pickupChecks.forEach((check) => { check.dataset.state = ""; });
  setSystemState("ready", "Sẵn sàng");
  setCargoState("empty", "Robot chưa nhận món", "Khoang chứa đang trống");
  activityFooter.dataset.active = "false";
  activityMessage.textContent = "Robot đang chờ lệnh giao hàng.";
  elevatorMessage.textContent = "Thang máy đang chờ ở tầng 1";
  elevatorDetail.textContent = "Robot sẽ tự gọi thang máy lên bếp";
  orderId.textContent = "CHƯA CÓ ĐƠN";
  elapsedTime.textContent = "00:00";
  updatePassengerDisplay("idle", "Thang máy trống", `Sức chứa ${ELEVATOR_CAPACITY} chỗ · Robot cần ${ROBOT_CAPACITY} chỗ`);
  stepElements.forEach((step) => { step.dataset.state = ""; });
  renderPosition();
}

allTableControls.forEach((table) => {
  table.addEventListener("click", () => {
    if (!running && continuousTimer === null) updateSelectedTable(table.dataset.floor, table.dataset.table);
  });
});
mqttForm.addEventListener("submit", connectMqtt);
mqttDisconnectButton.addEventListener("click", disconnectMqtt);
dispatchButton.addEventListener("click", () => {
  continuousActive = continuousMode.checked;
  startDelivery();
});
continuousMode.addEventListener("change", () => {
  if (!continuousMode.checked) {
    continuousActive = false;
    if (!running && continuousTimer !== null) {
      window.clearTimeout(continuousTimer);
      continuousTimer = null;
      dispatchButton.disabled = false;
      stopButton.disabled = true;
      allTableControls.forEach((table) => { table.disabled = false; });
      setSystemState("ready", "Sẵn sàng");
      activityMessage.textContent = "Giao liên tục đã tắt. Robot đang chờ lệnh giao hàng.";
    }
  }
});
stopButton.addEventListener("click", stopSimulation);
resetButton.addEventListener("click", resetSimulation);
updateSelectedTable(destinationFloor, destinationTable);
renderPosition();
