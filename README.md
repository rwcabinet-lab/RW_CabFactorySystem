# 系統櫃工廠新一代數位化系統（Web 3D + 拆單中台 + MES + ERP 對接）

本專案旨在兩年內分階段平滑替換現有外購系統（緯綸 FinDesign + FinBase + MES），建立具備自主資料主權、支援 **50～500 家外部加盟門市** 與 **3～5 位內部審單員**，並能直接對接廠內 CNC/開料設備與 ERP 的客製化系統櫃生產平台。

## 專案目錄結構

```text
RW_CabFactorySystem/
├── README.md                          # 專案總覽與開發路線圖
├── docs/
│   └── ARCHITECTURE.md                # 完整系統架構、工藝規則與 ERP 對接規格書
└── schemas/
    ├── panel-recipe.schema.json       # 板件參數化配方 JSON Schema（前後端共用契約）
    └── machining-catalog.seed.json    # 加工造型、DRC 防呆限制與計價規則設定範本
```

## 四階段兩年替換路線圖

1. **第 1～3 個月｜盤點與建立黃金測試基準**：收集現有系統產出的拆單表、CNC 加工碼與 ERP 單據，建立自動化對答案測試集（Shadow Testing）。
2. **第 3～9 個月｜後端中台與 MES/ERP 先行**：先建置訂單審核工作台、MES 排產（對花群組、8mm 貼合路由、補片插單、齊套看板）與 ERP 單據拋轉。
3. **第 9～18 個月｜Web 3D 前端與拆單引擎**：開發瀏覽器免安裝 Web 3D 設計器（2D 輪廓 + 3D 邊緣截面分段掃掠），並由內部審單員進行 3～6 個月雙軌實測。
4. **第 18～24 個月｜廠內閉環驗證與門市分批切換**：友好門市試點後分批遷移 50～500 家加盟店，完成舊系統平穩退場。

## 下一步建議

- 查看 [架構規格書](docs/ARCHITECTURE.md) 確認整體模組邊界與 5 張輸出表單邏輯。
- 查看 [板件配方 Schema](schemas/panel-recipe.schema.json) 與 [加工目錄範本](schemas/machining-catalog.seed.json)，準備建立 Web 3D 單板原型（MVP）。
