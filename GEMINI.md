# RW_CabFactorySystem 開發與變更遵循規則

本文件記錄本專案在實作與除錯過程中確立的核心架構與工藝規則，後續所有功能開發與修改皆須遵循：

## 0. 變更範圍嚴格控管原則
- **禁止擅自更改未提及的部分**：開發過程中，僅針對使用者明確指定的範圍進行實作或修改，嚴禁擅自更動未提及的功能、參數、版面或既有邏輯。

## 1. 3D 渲染效能原則
- **重複性示意物件一律採用 `InstancedMesh` + 共用 `Geometry` + 共用 `MeshBasicMaterial`**：
  - 例如 [panelGeometry.ts](apps/web/src/geometry/panelGeometry.ts) 中的 `buildDrillingHoleMeshes` 使用模組級共用 6 邊低面數圓柱幾何（`CylinderGeometry(1, 1, 1, 6)`）與共用無光照材質，將整片板件的所有鑽孔合併為單一 `InstancedMesh`（1 次 Draw Call）。
  - 禁止在迴圈內對每顆孔／重複物件各自建立獨立 `Mesh`、`Geometry` 與 `MeshStandardMaterial`。

## 2. 垂直分區堆疊與中立板左右子格（Bay）規則
- **中立板切分獨立子分區**：
  - 當垂直分區設定 `verticalDividerCount >= 1` 時，中立板左右各格（`CabinetZoneBay`）各自獨立設定 `格型態`（門片區 / 開放格）、`門片樣式`、`單門開門方向`（`doorHingeSide: 'left' | 'right'`）、`活隔`、`固隔` 與 `系統排孔規則`。
  - 中立板背面（`back`，朝 `-X`）對應左格、正面（`front`，朝 `+X`）對應右格；`01-L` 對應最左格、`01-R` 對應最右格。
- **分區立面縮圖與單張圖卡互動**：
  - 「垂直分區堆疊」預設僅顯示等比立面縮圖方塊；點選方塊才展開對應分區／子格圖卡並同步 3D 醒目顯示（`MachiningHighlightTarget` `kind: 'zone'`），再次點選則收起圖卡並取消 3D 高亮。

## 3. 分區系統排孔（64 / 32 規則）
- **Y 軸孔位計算（`computeZoneLineBoringOffsets`）**：
  1. 下緣首孔預設距空間下緣 `64mm`、上緣首孔預設距空間上緣 `64mm`。
  2. 往空間中心每 `32mm` 新增一對孔；若新增兩孔距離小於 `32mm`（`minPairGapMm`），取消該兩孔並改於兩孔中心開 1 孔。
  3. 當最終保留之最中間兩孔間距不足 `64mm`（`midThresholdMm`）時，保留該兩孔並取中心再開 1 孔。
- **X 軸排數（`computeLineBoringColumns`）**：
  - 取消最少兩排限制，支援 `row_count >= 1`（`1` 排對齊前緣；`2` 排為前後緣；`3` 排以上於前後緣之間等分插入中間排）。
  - 左右側板因對稱旋轉，單排時須透過 `single_row_end` 確保左右側板皆對齊櫃體前緣。
- **固隔對位排孔**：
  - 廠內固隔器（`fixed_shelf_connector`）固定使用排孔孔位，因此分區排孔不依固隔切分；固隔高度對齊最近之排孔位置，且不於側板重複產生會碰撞的 K1~K4 結合孔。

## 4. 參數化板件延伸與覆寫同步規則
- **側板延伸落地須寫入 `cabinetConfig.extensions`**：
  - 在 3D 拖曳標準櫃 `01-L` / `01-R` 下緣延伸至地面時，應更新 `extensions.leftSideBottom` / `rightSideBottom`，不可直接將舊 `hardware_groups` 快照寫入 `panelOverrides`，否則會導致底板 KD／木榫孔與分區排孔位置停留在錯誤高度。
- **分區異動同步清除過期五金覆寫**：
  - 當 `zones` 變更時，須同步清除 `01-L`、`01-R` 及 `02-Z*` / `03-Z*` / `06-Z*` / `08-Z*` 的舊 `panelOverrides.hardware_groups` 快照，確保門片鉸鍊方向與排孔設定即時反映於 3D 與鑽孔表。
- **結合五金單一編輯入口原則（關聯板件孔位唯讀）**：
  - 由來源板件結合五金自動產生的關聯板件結合孔圖卡（`mate-*` 與 `joint_*_side`）一律鎖定為唯讀；僅保留來源板件（如橫板／中立板 `joint_*_horiz`、門板 `hinge_cup` 等）作為單一編輯入口，修改後自動同步更新關聯板材孔位。

## 5. 板件標籤列印與 TSC TE310 規範
- **隔離 `<iframe>` 列印機制（禁止對主頁直接 `window.print()`）**：
  - [PanelLabelsSheet.tsx](apps/web/src/components/PanelLabelsSheet.tsx) 必須將已勾選標籤複製到獨立隱藏 `<iframe>` 後再觸發列印，避免主畫面 `h-screen` / `flex` 外層容器在 Win11 Chrome 撐出多餘空白頁（確保勾選 N 張即輸出 N 頁）。
- **明確指定 `@page` 尺寸**：
  - 依排版模式於列印 CSS 明確指定 `@page { size: 100mm 70mm; margin: 0; }`（或 `70mm 100mm`），避免被全域 [index.css](apps/web/src/index.css) 的 `A4 portrait` 覆蓋。
- **標籤圖示繪製規範**：
  - 右側板件矩形須依真實長寬比例（`topDimMm` × `rightDimMm`）等比縮放，不可使用固定正方形；矩形中央維持空白（不印 `川` / `三` 木紋字）；鉸鍊符號採用「杯孔大圓 + 上下兩顆螺絲小圓」。
- **TSC TE310 驅動永久設定（Win10 / Win11）**：
  - 印表機紙張設為 `USER (100.0 × 70.0 mm)`、方向設為 `橫向(L)`；在 Win11 須同時於「列印喜好設定」與「印表機內容 → 進階 → 列印預設值」兩處設定 `橫向(L)` 才會永久生效。
