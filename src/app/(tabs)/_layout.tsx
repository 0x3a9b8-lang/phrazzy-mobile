import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { Fragment } from 'react';
import { useColorScheme } from 'react-native';

import { PhrazzyImportsFolderSetupGate } from '@/components/phrazzy-imports-folder-setup-gate';
import { Colors } from '@/constants/theme';

export default function TabsLayout() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'unspecified' ? 'light' : scheme];

  return (
    <Fragment>
      <PhrazzyImportsFolderSetupGate />
      <NativeTabs
        backgroundColor={colors.background}
        indicatorColor={colors.backgroundElement}
        labelStyle={{ selected: { color: colors.text } }}>
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Label>Decks</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={require('@/assets/images/tabIcons/home.png')}
            renderingMode="original"
          />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="review">
          <NativeTabs.Trigger.Label>Review</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={require('@/assets/images/tabIcons/explore.png')}
            renderingMode="original"
          />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="settings">
          <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon
            src={require('@/assets/images/tabIcons/explore.png')}
            renderingMode="original"
          />
        </NativeTabs.Trigger>
      </NativeTabs>
    </Fragment>
  );
}
