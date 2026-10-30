# Nephilim

## What it is

A Windows desktop application that gives you direct control over every device on
your own local network: see who is connected, cap a device's bandwidth to any
percentage, cut it off entirely, or add latency on demand. Built on the same
layer-2 mechanics as the classic LAN control tools — ARP cache manipulation plus
raw packet capture and injection through Npcap.

Nephilim is a ground-up implementation. No code, assets, or strings are taken from
any commercial product; the behavior is reproduced from a documented protocol
analysis (`docs/ANALYSIS.md`).

## Who uses it

A home or small-office network owner who is technically comfortable but not a
network engineer. They open Nephilim when the Wi-Fi feels slow, when a roommate is
saturating the uplink, or when they want to test how an app behaves on a bad
connection. They are at a desk, on a laptop, usually in the evening, usually in a
dark room. They want the device list to be right, the control to act
immediately, and the tool to never leave their network in a broken state after
they close it.

## What success looks like

- Open the app, see the real device list within about five seconds.
- Identify a device by name and vendor without reading MAC addresses.
- Drag one slider and watch that device's throughput fall.
- Close the app and find the network fully restored.

## Non-negotiables

- **Reversibility.** Every poison is reverted on stop, on reset, and on window
  close. A crash must not leave the user offline.
- **Honesty about state.** The UI never claims a device is cut when the engine
  could not reach it. Errors surface in the interface, naming the problem and
  the recovery.
- **Only the local subnet.** Nephilim refuses to target the gateway or itself.
- **Administrator.** Raw capture and ARP writes require elevation; the app is
  manifest-elevated and says so plainly when a driver is missing.

## Surface

Operate. This is a tool someone uses to complete a task, on a desktop, under
their own hands. Familiarity and speed outrank expression.
