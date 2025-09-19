/**
 * @format
 */

import {AppRegistry} from 'react-native';
import BackgroundFetch from 'react-native-background-fetch';
import App from './App';
import {processPendingJobs} from './src/uploadQueue';
import {name as appName} from './app.json';

AppRegistry.registerComponent(appName, () => App);

BackgroundFetch.registerHeadlessTask(async event => {
  try {
    await processPendingJobs();
  } finally {
    BackgroundFetch.finish(event.taskId);
  }
});
