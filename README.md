# 칠교 아틀리에 (Tangram Atelier)

따뜻한 원목/리넨 감성과 이중 자석 스냅, 관대한 IoU 판정이 살아있는 모바일 우선 칠교놀이(Tangram) 퍼즐 앱입니다.  
**검증된 200개 스테이지**와 **완료 전 영구 자동 저장 무한 랜덤 모드**를 지원하며, GitHub Actions를 통해 Android `.apk`를 자동으로 빌드할 수 있습니다.

---

## 주요 기능

- **수학적 단일 규격 (`src/engine/geometry.ts`)**: `[0, 4] × [0, 4]`(면적 `16.0`) 기준 7조각, 45° 8방향 회전 및 평행사변형 좌우 반전 지원
- **이중 자석 스냅 & 관대한 IoU 판정 (`src/engine/snap.ts`, `src/engine/validator.ts`)**:
  - 45° 회전 디텐트(`±15°`) + 쌍둥이/대칭 슬롯 1순위 & 정점/변 정렬 2순위 자석 스냅
  - ID 비교 없이 `256 × 256` 오프스크린 래스터 마스크 IoU로 멀티 솔루션·미세 오차 허용 및 0.2초 자동 정돈
- **검증된 200개 스테이지 (`src/data/stages.json`)**:
  - 입문(1–20), 초급(21–70), 중급(71–140), 고급(141–200)
  - 200개 전수 자동 검증 통과 (면적 16.0, 겹침 0, 단일 연결, $D_8$ 중복 해시 0개, IoU 자가 검증 200/200)
- **무한 랜덤 모드 + 영구 자동 저장 (`src/engine/randomGenerator.ts`, `src/engine/storage.ts`)**:
  - `tangram_random_state_v1`에 진행 상태를 즉시 저장해 앱 재실행 후에도 완료 전까지 동일 퍼즐과 조각 위치 복원
- **순수 TypeScript 엔진 분리 (`src/engine/`)**: React/DOM 의존성 없이 독립 설계되어 React Native/Flutter 이식 가능

---

## GitHub Actions로 Android APK 빌드 및 설치 방법

이 저장소를 GitHub에 푸시하면 [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml)이 자동으로 실행되어 Android APK를 생성합니다.

### 1. GitHub에 코드 올리기
```bash
git init
git add .
git commit -m "Initial commit: Tangram Atelier (200 stages + Android APK CI)"
git branch -M main
git remote add origin https://github.com/<내-아이디>/<저장소-이름>.git
git push -u origin main
```

### 2. APK 다운로드 및 스마트폰 설치
1. GitHub 저장소 상단 **Actions** 탭 → **Build Android APK** 워크플로우 클릭
2. 완료된 실행 항목 하단의 **Artifacts**에서 **`tangram-atelier-apk`** 다운로드 후 압축 해제
3. `tangram-atelier-debug.apk` 파일을 Android 스마트폰으로 옮겨 설치 *(디버그 키로 자동 서명되어 있어 별도 설정 없이 바로 설치 가능)*

> **태그 릴리즈 자동 배포**: `git tag v1.0.0 && git push origin v1.0.0`을 실행하면 GitHub **Releases** 페이지에 APK가 자동 첨부됩니다.

### 3. (선택) 정식 서명된 Release APK 빌드하기
Play Store 배포 등 릴리즈 서명이 필요하면 GitHub 저장소의 **Settings → Secrets and variables → Actions**에 아래 4개 시크릿을 등록하세요:
- `ANDROID_KEYSTORE_BASE64`: `base64 -w 0 release-keystore.jks` 출력값
- `ANDROID_KEYSTORE_PASSWORD`: 키스토어 비밀번호
- `ANDROID_KEY_ALIAS`: 키 별칭
- `ANDROID_KEY_PASSWORD`: 키 비밀번호

등록 후 워크플로우를 실행하면 `tangram-atelier-release.apk`도 함께 생성됩니다.

---

## 로컬 개발 & 검증 명령어

```bash
npm install               # 의존성 설치
npm run dev               # 로컬 개발 서버 실행
npm test                  # Vitest 자동화 테스트 (200스테이지 전수 검증 포함)
npm run build             # TypeScript 검사 + Vite 프로덕션 빌드
npm run generate-stages   # 200개 스테이지 재생성 및 검증 리포트 출력
npm run android:sync      # 웹 빌드 후 Capacitor Android 자산 동기화
```
