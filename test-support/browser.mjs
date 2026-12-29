import { chromium } from 'playwright'

export const launchBrowser = () => chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
