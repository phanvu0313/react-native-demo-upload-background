# React Native Background Upload Demo

Demo ứng dụng React Native (RN 0.66) mô phỏng hai cơ chế upload nền:

- `Fetch + BackgroundFetch`: xử lý FormData + hàng chờ bằng MMKV.
- `Background Upload`: dùng `react-native-background-upload` (NSURLSession background) + thông báo tiến độ dạng Instagram.

## Cài đặt nhanh

```bash
# Clone và cài đặt phụ thuộc JS
yarn install

# iOS: cài Pods (nhớ export LANG để tránh lỗi encoding)
cd ios
LANG=en_US.UTF-8 pod install
cd ..
```

Sau khi `yarn install`, script `postinstall` sẽ áp dụng patch cho `react-native-background-upload` (bật `waitsForConnectivity`).

## Chạy ứng dụng

```bash
# iOS simulator
yarn ios

# Android
yarn android
```

Trong app có thể chọn chế độ upload, thêm job khi offline và kiểm tra thông báo iOS.
