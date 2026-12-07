class WatchProcess {
  constructor(onDeviceUpdate) {
    this.onDeviceUpdate = onDeviceUpdate;
    this.devices = new Map();
    /** Set once Synapse's log has listed devices in this run. */
    this.receivedData = false;
  }

  stop() {}
  start() {}
}

module.exports = { WatchProcess };
