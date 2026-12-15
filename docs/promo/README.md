# 匕首港｜今晚，开团。

[![播放匕首港宣传片：红白灯塔下，一艘帆船驶入钴蓝色海湾。](cover.jpg)](./dhol-promo.mp4?raw=true)

[下载成片](./dhol-promo.mp4?raw=true) · [封面](./cover.jpg) · [打开匕首港](https://screenol.pages.dev/)

32 秒 · 1920 × 1080 · 30 fps · H.264 / AAC 立体声 · 中文画面，无旁白。主信息均可静音阅读。

从发出邀请到投出第一对骰子，跟着游侠「风铃」出航。角色、雾灯湾海图、招式和对手均为虚构示例。界面按「瑞士纸墨」风格为动效重绘、简化，并非操作录屏。片中「破浪」是玩家编排的示例行动，不是内置规则；行动编辑器、地图绑定等自动化需要按桌启用。

| 时间 | 分镜 |
| --- | --- |
| 00–04 | 灯塔亮起，今晚开团 |
| 04–08 | 分享房间链接，三位伙伴到齐 |
| 08–12 | 从 DHSheet 或 PbDH 投递角色卡 |
| 12–16 | 共享地图上画出绕行路线 |
| 16–20 | 用积木编排「破浪」：选目标、投检定、命中则击退 |
| 20–24 | 希望 11，恐惧 5，敏捷 +2，总值 18 |
| 24–28 | 命中难度 15 的雾海巨鱿，让出航路 |
| 28–32 | 夜港灯塔和入口网址 |

## 复刻或改剪

- [film.py](source/film.py)：逐帧绘制灯塔、海浪、角色、海图、界面和十二面骰。每段 4 秒，转场由 `frame()` 统一调度。
- [score.py](source/score.py)：原创配乐《灯语》，120 BPM、16 小节。旋律、打击乐、海浪、点击、积木落位和滚骰声均由振荡器与滤波噪声合成，不依赖外部素材或采样。
- [render.sh](source/render.sh)：编码、合成、截取封面并完整解码校验。仅用于制作宣传片，不参与应用构建。

在本目录下执行。参考环境为 Python 3.12、FFmpeg 7.1（含 libx264 与 AAC），系统安装 Noto Sans CJK 与 DejaVu Sans 字体。Debian 对应软件包为 `ffmpeg fonts-noto-cjk fonts-dejavu-core`。非默认字体目录可通过 `DHOL_FONT_DIR` 指定根目录，保留 `film.py` 顶部列出的字体相对路径。

```sh
python -m venv /tmp/dhol-film-venv
. /tmp/dhol-film-venv/bin/activate
python -m pip install numpy==2.3.5 scipy==1.17.0 skia-python==138.0
sh source/render.sh /tmp/dhol-film-output
```

输出目录中包含静音分轨 `visuals.mp4`、混音分轨 `signal.wav`、成片 `dhol-promo.mp4` 和 `cover.jpg`；同名文件会被覆盖。不同字体、系统或编码器版本可能造成像素或压缩差异。
