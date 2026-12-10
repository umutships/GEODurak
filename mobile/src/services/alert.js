import { Alert, Platform } from 'react-native';

// Alert.alert does nothing on react-native-web, so fall back to browser dialogs.
export const showAlert = (title, message) => {
  if (Platform.OS === 'web') window.alert(`${title}\n${message}`);
  else Alert.alert(title, message);
};

export const confirmAction = (title, message, onConfirm) => {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) onConfirm();
  } else {
    Alert.alert(title, message, [{ text: 'Vazgeç', style: 'cancel' }, { text: 'Evet', onPress: onConfirm }]);
  }
};
