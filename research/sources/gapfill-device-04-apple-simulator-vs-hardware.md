Source: https://developer.apple.com/documentation/xcode/testing-in-simulator-versus-testing-on-hardware-devices
Title: Device Hub | Apple Developer Documentation
Fetched: 2026-12-27T04:27:39.125Z

# Device Hub

Manage the simulated and physical devices that you use to test your app.

## [Overview](https://developer.apple.com/documentation/xcode/device-hub\#Overview)

You manage all the devices that appear in Xcode as run destinations using Device Hub.

Run your app on simulated devices in Device Hub to quickly evaluate new features and fix bugs, and to see how your interface works on devices that you don’t have physical access to. Run your app on physical devices to test features or services that have hardware dependencies or investigating performance issues. For more information, see [Running your app on simulated or physical devices](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices).

![A screenshot of the Device Hub expanded window showing the sidebar on the left with available devices, the canvas in the middle running an iPhone simulator, and the inspector on the right showing an app installed.](https://developer.apple.com/tutorials/images/com.apple.Xcode/device-hub-anatomy@2x.png)

In Xcode, when you run your app on a simulated or physical device, Device Hub opens a compact window showing your app on a device screen where you can interact with it using your Mac controls. For physical devices, you can interact with the view in Device Hub and the physical device simultaneously. For more information, see [Interacting with your app in Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub).

For more controls, expand the Device Hub compact window to show the sidebar, canvas, and inspector areas separately. Use the inspector to change the appearance of a device, get basic information (such as the name, operating system version, and device ID), download diagnostic files, and more.

To manage your simulated and physical devices, select a device in the sidebar to see the status in the canvas. To add physical devices, use Device Hub to pair devices wirelessly or using a cable connected to your Mac. For more information, see [Managing your simulated and physical devices in Device Hub](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub).

## [Topics](https://developer.apple.com/documentation/xcode/device-hub\#topics)

### [Essentials](https://developer.apple.com/documentation/xcode/device-hub\#Essentials)

[Running your app on simulated or physical devices](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices)

Launch your app on a simulated iOS, iPadOS, tvOS, visionOS, or watchOS device, or on a physical device paired with your Mac.

[Managing your simulated and physical devices in Device Hub](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub)

Add custom simulators and pair physical devices with your Mac so you can choose them as run destinations in Xcode.

[Enabling Developer Mode on a device](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)

Grant or deny permission for locally installed apps to run in iOS, iPadOS, watchOS, and visionOS.

### [Device interactions](https://developer.apple.com/documentation/xcode/device-hub\#Device-interactions)

[Configuring the environment of a simulated device](https://developer.apple.com/documentation/xcode/configuring-the-environment-of-a-simulated-device)

Modify the settings of a simulated device.

[Interacting with your app in Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub)

Use Device Hub to control interactions with your apps on simulated and physical devices.

[Interacting with your visionOS app in Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-visionos-app-in-device-hub)

Use Device Hub to navigate spaces and control interactions with your visionOS apps running on simulated visionOS devices.

[Capturing screenshots and videos from devices](https://developer.apple.com/documentation/xcode/capturing-screenshots-and-videos-from-devices)

Record interactions and capture screenshots of your app for sharing, review, or App Store submission.

[Interacting with devices using the command line](https://developer.apple.com/documentation/xcode/interacting-with-devices-using-the-command-line)

Manage simulated and physical devices from the command line.

### [Device details](https://developer.apple.com/documentation/xcode/device-hub\#Device-details)

[Locating device identifiers](https://developer.apple.com/documentation/xcode/locating-device-identifiers)

Get the unique identifier for a device before registering it in your developer account.

[Managing apps on devices](https://developer.apple.com/documentation/xcode/managing-apps-on-devices)

Find, add, and remove apps installed for testing on simulated and physical devices.

## [See also](https://developer.apple.com/documentation/xcode/device-hub\#see-also)

### [Tuning and debugging](https://developer.apple.com/documentation/xcode/device-hub\#Tuning-and-debugging)

[Debugging](https://developer.apple.com/documentation/xcode/debugging)

Identify and address issues in your app using the Xcode debugger, Xcode Organizer, Metal debugger, and Instruments.

[Performance and metrics](https://developer.apple.com/documentation/xcode/performance-and-metrics)

Measure, investigate, and address the use of system resources and issues impacting performance using Instruments and Xcode Organizer.

[Testing](https://developer.apple.com/documentation/xcode/testing)

Develop and run tests to detect logic failures, UI problems, and performance regressions.