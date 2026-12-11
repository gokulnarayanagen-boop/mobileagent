/**
 * @format
 */

// Full URL support for the Anthropic SDK (React Native's URL is partial).
import 'react-native-url-polyfill/auto';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { AssistRoot } from './src/assist/AssistRoot';
import { scheduledTaskHeadless } from './src/plans/scheduledTaskEntry';

AppRegistry.registerComponent(appName, () => App);
// Hosted by AssistActivity: the "hold home" panel and the share sheet.
AppRegistry.registerComponent('DexAssist', () => AssistRoot);
AppRegistry.registerComponent('MobileAgentAssist', () => AssistRoot);
// Scheduled tasks ("every morning at 8, brief me"), run by ScheduledTaskService.
AppRegistry.registerHeadlessTask('MobileAgentScheduledTask', () => scheduledTaskHeadless);
