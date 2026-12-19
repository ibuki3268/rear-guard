# src/three/assets

外部の素材。すべて Poly Haven（https://polyhaven.com）の CC0（パブリックドメイン。クレジット表記も不要）。
ブラウザで重くならないよう、配布されている 1K 版を使っている。

| フォルダ | 素材 | 元のページ | 使い道 |
|---|---|---|---|
| wood/ | Wood Table 001（1.5m 四方） | https://polyhaven.com/a/wood_table_001 | 基本の木目：付け柱・手すり・蛇腹・柱・梁・扉・ランプの台 |
| wood/ | Dark Paneled Wood（1.4m 四方） | https://polyhaven.com/a/dark_paneled_wood | 壁の腰壁の板張り |
| wood/ | Lacquered Cherry Wood（1m 四方） | https://polyhaven.com/a/lacquered_cherry_wood | シャンデリアの付け根（天井の円盤） |
| fabric/ | Curly Teddy Checkered（0.56m × 0.47m） | https://polyhaven.com/a/curly_teddy_checkered | 部屋いっぱいの床のカーペット。元の色（チェック柄）は使わず、起毛の陰影（`*_ao_*`）を色に使って赤く染める |
| fabric/ | Curly Teddy Natural（0.34m 四方） | https://polyhaven.com/a/curly_teddy_natural | 中央の通路の絨毯。素材の色のまま |
| stone/ | Seaside Rock 1（2m 四方） | https://polyhaven.com/a/seaside_rock | 扉の上の扇窓の石のアーチと要石 |
| wood/ | Dark Wood（2m 四方） | https://polyhaven.com/a/dark_wood | 扉の扉板と鏡板（濃い色に補正） |
| chandelier/ | Chandelier 03（幅 0.78m × 高さ 1.04m） | https://polyhaven.com/a/Chandelier_03 | シャンデリア（glTF） |

- `*_diff_*`：色、`*_ao_*`：細かいくぼみの陰影、`*_nor_gl_*`：凹凸（法線マップ、OpenGL 形式）、`*_rough_*`：つやの無さ、`*_arm_*`：金属らしさとつや
- glTF の中のテクスチャのパス（`textures/...`）は、chandelier.ts で Vite の URL に読み替えている
