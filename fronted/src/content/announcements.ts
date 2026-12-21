// 公告编辑区：共 100 个位置，按发布顺序从上往下填写。
// 每次只需填 version 和 content；两项都填写后才会显示，最后一条自动置顶并标记「最新」。
// content 第一行是标题，空行分段；可用 - 开头写列表、**文字** 加粗、[名称](https://网址) 添加链接。
// 内容中的反引号 ` 和 ${ 需要加反斜杠转义。版本号可自由修改，不参与排序。
export const announcements = [
  // 01
  {
    version: 'v1.0.0',
    content: `欢迎来到匕首港


- **进入房间：**填写「你的称呼」后创建房间，或输入同伴提供的六位邀请码加入。进入后可点击「分享链接」，邀请其他玩家。
- **发送角色卡：**在 [SRD 车卡器](https://dhsheet.top) 或 [pbdh 车卡器](https://daggerheart.cn/pbdh)中，将角色卡直接发送到房间，无需导入角色卡文件。点击角色的「完整信息」可查看卡面。
- **房间内操作：**可以掷骰、查看记录、管理角色资源，并使用恐惧点、倒计时等跑团工具。
- **保存与恢复：**通过房间顶部的「导出」保存备份；需要恢复时，在主页选择备份文件并点击「恢复房间」。同一称呼下的历史房间也可从主页快速进入。`,
  },
  // 02
  {
    version: 'v1.1.0',
    content: `战斗与地图功能上线


- **战斗：**从「战斗」打开敌人库，创建敌人并加入底部手牌，记录生命与压力；选择敌人和目标角色后，可以进行攻击掷骰。
- **地图：**在共享方格地图上放置职业或怪物 token，调整名称、体型与位置，也可以上传自选头像。
- **标记与距离：**使用画笔和橡皮擦标注战场，选中 token 后可查看距离范围。token 与笔迹会同步给房间内的其他玩家。`,
  },
  // 03
  {
    version: 'v1.1.1',
    content: `地图浮窗、常用图形与自定义地图


- **地图浮窗：**点击地图右上角的「最小化」，即可一边看地图，一边掷骰或查看角色卡。浮窗会自动容纳所有 token，支持拖动位置和调整大小，token 与笔迹实时同步；需要操作地图时，点击「展开」。
- **常用图形：**画笔旁新增三角形、圆形、矩形、正方形和扇形，选择后按住左键拖动即可绘制。
- **自定义地图：**点击「覆盖地图」，上传或拖入地图图片，调整位置与缩放后应用，作为房间地图底图。`,
  },
  // 04
  {
    version: 'v1.2.0',
    content: `掷骰、战斗相关自动化


- **可选自动化模块：**所有自动化可以在设置中单独开启，默认原版纯手动，保留即兴空间。
- **主页面：**恐惧结果自动增加恐惧点、希望结果同理，兼容反应掷骰和关键成功。
- **地图：**可绑定角色和敌人 token，GM 在地图里直接攻击，玩家端出现弹窗以标记资源；可选择在 token 旁展示资源状态。
- **v1.3.0 前瞻：**增加行动编辑器，预设好后同样可在地图直接进行行动（包括普通攻击和领域卡）。`,
  },
  // 05
  { version: 'v1.3.0', content: `玩家行动编辑器上线

  - **行动编辑器：**在自动化选项中打开行动编辑器与地图token绑定之后，每个角色可以单独编辑预设行动，最多可携带六个。通过积木搭建出自己想要的自动化，在地图上右键token快捷使用。
  - **反馈&建议：**由于工程量较大，我已经尽力测试，但难免有所疏漏，大家如遇问题或有建议可直接在行动编辑器内置的通道反馈。
  - **注意事项：**请先开启“地图绑定”，然后再开启“地图自动化”。先将账号与角色卡绑定，然后放置token时才会自动与对应角色绑定、调用角色装配的行动。
  - **观看视频：**请前往B站搜索“不冻港乄”(UID:1950618948)，会有视频版更新日志与介绍视频。
  - **v1.3.1 前瞻：**添加状态编辑器。目前的状态只是作为展示与判定使用，无自动化效应。下一个版本将编辑状态的自动化效应。
  - **v1.3.2 前瞻：**增加“聚焦”可选项，既可以只作为地图内的展示效果，也可以调用对应“聚焦时”、“聚焦结束时”等自动化效应。
  - **画饼：**可能会添加动画...或许吧！
  ` },
  // 06
  {
    version: 'v1.3.1',
    content: `入场动效、主题调色上线


- **计划调整说明：**原计划先行的状态编辑器涉及较多规则判断与自动化联动，继续打磨一段时间，同时还要修复行动编辑器相关问题。所以本次先带来一批视觉与交互体验优化。
- **入场过渡动画：**创建房间、加入房间、恢复房间以及从历史记录快捷进入时，增加全新的过渡动画。
- **主题与可视化调色：**新增 3 套亮色主题与 3 套暗色主题。点击「进入编辑模式」即可直接点选页面各区域自由调色并实时预览。所有配色仅保存在本机浏览器，不会影响同房间的其他玩家。`,
  },
  // 07
  {
    version: 'v1.3.2 · 2026-12-16',
    content: `临时更新


- **内测开放：**状态编辑器、特效已开发完成。但个人精力终有限，尽力测试也未必能完全覆盖，故开放内测功能，前往Q群(1131053999)即可申请体验。
- **宣传视频：**首支宣传视频上线，请[前往Bilibili查看](https://www.bilibili.com/video/BV1nnmDzmEbp?vd_source=c68f0416da6d20db95ed401f15da62a9)。`,
  },
  // 08
  {
    version: 'v1.4.0',
    content: `状态编辑器、特效与聚焦上线


经过一段时间的内测，现放出之前画下的大饼！

- **状态编辑器：**通过积木创建自定义状态，为玩家角色或敌人设置常驻修正、触发效果与解除条件。可以用来拼凑出部分设计数值的领域卡。
- **特效：**支持在地图上手动放置持续特效，在行动编辑器中配置一次性特效，以及在状态编辑器中添加跟随目标的持续特效。
- **场景与聚焦：**GM 可以在地图中开始、结束场景；右键 token 可以设置聚焦。既可用于桌面展示，也可联动对应的状态触发与解除规则。
- **通知与房间记录：**结果通知改为简洁摘要，房间记录按角色、行动、目标与结果展示；行动执行的详细步骤可以按需展开。
- **使用方式：**在房间的自动化设置中，按需开启「特效」与「状态自动化」。是否启用、启用哪些功能，仍由各桌自行选择。
- **反馈与建议：**如遇问题或有建议，欢迎通过行动编辑器内置的反馈入口，或前往 Q 群（1131053999）告诉我。`,
  },
  // 09
  { version: '', content: `` },
  // 10
  { version: '', content: `` },
  // 11
  { version: '', content: `` },
  // 12
  { version: '', content: `` },
  // 13
  { version: '', content: `` },
  // 14
  { version: '', content: `` },
  // 15
  { version: '', content: `` },
  // 16
  { version: '', content: `` },
  // 17
  { version: '', content: `` },
  // 18
  { version: '', content: `` },
  // 19
  { version: '', content: `` },
  // 20
  { version: '', content: `` },
  // 21
  { version: '', content: `` },
  // 22
  { version: '', content: `` },
  // 23
  { version: '', content: `` },
  // 24
  { version: '', content: `` },
  // 25
  { version: '', content: `` },
  // 26
  { version: '', content: `` },
  // 27
  { version: '', content: `` },
  // 28
  { version: '', content: `` },
  // 29
  { version: '', content: `` },
  // 30
  { version: '', content: `` },
  // 31
  { version: '', content: `` },
  // 32
  { version: '', content: `` },
  // 33
  { version: '', content: `` },
  // 34
  { version: '', content: `` },
  // 35
  { version: '', content: `` },
  // 36
  { version: '', content: `` },
  // 37
  { version: '', content: `` },
  // 38
  { version: '', content: `` },
  // 39
  { version: '', content: `` },
  // 40
  { version: '', content: `` },
  // 41
  { version: '', content: `` },
  // 42
  { version: '', content: `` },
  // 43
  { version: '', content: `` },
  // 44
  { version: '', content: `` },
  // 45
  { version: '', content: `` },
  // 46
  { version: '', content: `` },
  // 47
  { version: '', content: `` },
  // 48
  { version: '', content: `` },
  // 49
  { version: '', content: `` },
  // 50
  { version: '', content: `` },
  // 51
  { version: '', content: `` },
  // 52
  { version: '', content: `` },
  // 53
  { version: '', content: `` },
  // 54
  { version: '', content: `` },
  // 55
  { version: '', content: `` },
  // 56
  { version: '', content: `` },
  // 57
  { version: '', content: `` },
  // 58
  { version: '', content: `` },
  // 59
  { version: '', content: `` },
  // 60
  { version: '', content: `` },
  // 61
  { version: '', content: `` },
  // 62
  { version: '', content: `` },
  // 63
  { version: '', content: `` },
  // 64
  { version: '', content: `` },
  // 65
  { version: '', content: `` },
  // 66
  { version: '', content: `` },
  // 67
  { version: '', content: `` },
  // 68
  { version: '', content: `` },
  // 69
  { version: '', content: `` },
  // 70
  { version: '', content: `` },
  // 71
  { version: '', content: `` },
  // 72
  { version: '', content: `` },
  // 73
  { version: '', content: `` },
  // 74
  { version: '', content: `` },
  // 75
  { version: '', content: `` },
  // 76
  { version: '', content: `` },
  // 77
  { version: '', content: `` },
  // 78
  { version: '', content: `` },
  // 79
  { version: '', content: `` },
  // 80
  { version: '', content: `` },
  // 81
  { version: '', content: `` },
  // 82
  { version: '', content: `` },
  // 83
  { version: '', content: `` },
  // 84
  { version: '', content: `` },
  // 85
  { version: '', content: `` },
  // 86
  { version: '', content: `` },
  // 87
  { version: '', content: `` },
  // 88
  { version: '', content: `` },
  // 89
  { version: '', content: `` },
  // 90
  { version: '', content: `` },
  // 91
  { version: '', content: `` },
  // 92
  { version: '', content: `` },
  // 93
  { version: '', content: `` },
  // 94
  { version: '', content: `` },
  // 95
  { version: '', content: `` },
  // 96
  { version: '', content: `` },
  // 97
  { version: '', content: `` },
  // 98
  { version: '', content: `` },
  // 99
  { version: '', content: `` },
  // 100
  { version: '', content: `` },
] satisfies { version: string; content: string }[]
