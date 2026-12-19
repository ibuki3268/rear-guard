# src/three/assets

外部の素材。すべて Poly Haven（https://polyhaven.com）の CC0（パブリックドメイン。クレジット表記も不要）。
ブラウザで重くならないよう、配布されている 1K 版を使っている。

| フォルダ | 素材 | 元のページ | 使い道 |
|---|---|---|---|
| wood/ | Wood Table 001（1.5m 四方） | https://polyhaven.com/a/wood_table_001 | 基本の木目：付け柱・手すり・蛇腹・柱・梁・扉・ランプの台 |
| wood/ | Dark Paneled Wood（1.4m 四方） | https://polyhaven.com/a/dark_paneled_wood | 壁の腰壁の板張り |
| wood/ | Lacquered Cherry Wood（1m 四方） | https://polyhaven.com/a/lacquered_cherry_wood | シャンデリアの付け根（天井の円盤） |
| fabric/ | Quatrefoil Jacquard Fabric（0.28m 四方） | https://polyhaven.com/a/quatrefoil_jacquard_fabric | 部屋いっぱいの床のカーペット。3.5 倍に拡大して貼る |
| chandelier/ | Chandelier 03（幅 0.78m × 高さ 1.04m） | https://polyhaven.com/a/Chandelier_03 | シャンデリア（glTF） |

- `*_diff_*`：色、`*_nor_gl_*`：凹凸（法線マップ、OpenGL 形式）、`*_rough_*`：つやの無さ、`*_arm_*`：金属らしさとつや
- glTF の中のテクスチャのパス（`textures/...`）は、chandelier.ts で Vite の URL に読み替えている
