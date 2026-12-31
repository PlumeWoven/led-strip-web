# LED Strip for the browser

Controls BJ_LED / BJ_LED_M Bluetooth LED strips (the ones sold with the MohuanLED app) from a web page. It needs a browser that gives pages Bluetooth, such as Bluefy on iPhone.

- `protocol.js` the strip's commands, colours and effects; `strip.js` the connection, effects and timer; `app.js` the screen. No build step.
- `npm test` checks the commands against captured ones. `npm run test:page <folder for screenshots>` runs the page in headless Chrome with a pretend strip.

The commands were worked out by [8none1/bj_led](https://github.com/8none1/bj_led).
