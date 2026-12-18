// Prints what the widget would show with default settings, without starting Electron: npm run snapshot
import { collect } from '../src/main/collect'
import { builtins } from '../src/main/providers'

collect(null, {
  providers: builtins,
  isEnabled: (provider, detected) => provider.autoEnable && detected,
  settingsFor: () => ({})
}).then(({ snapshot, runs }) => console.log(JSON.stringify({ runs, snapshot }, null, 2)))
