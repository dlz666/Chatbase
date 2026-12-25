import type {
  ConversationThread,
  CourseNode,

} from '../types/study.ts';

export const INITIAL_COURSES: CourseNode[] = [
  {
    id: 'course-em',
    title: '大学物理 · 电磁学',
    subtitle: '静电场、恒定磁场与麦克斯韦方程组',
    chapters: [
      {
        id: 'ch-4',
        code: '第四章',
        title: '静电场中的导体与电介质',
        sections: [
          {
            id: 'sec-4-1',
            code: '4.1',
            title: '导体的静电平衡条件',
            description: '理解导体内部场强为零、等势体性质以及空腔静电屏蔽分析。',
          },
          {
            id: 'sec-4-2',
            code: '4.2',
            title: '电偶极子在外电场中的力矩与能量',
            description: '建立偶极矩矢量定义 p = q·l，为磁偶极矩类比打下基础。',
          },
        ],
      },
      {
        id: 'ch-5',
        code: '第五章',
        title: '恒定磁场与磁介质',
        sections: [
          {
            id: 'sec-5-1',
            code: '5.1',
            title: '毕奥-萨伐尔定律',
            description: '电流元 dB 矢量叉乘结构与有限长载流直导线积分。',
          },
          {
            id: 'sec-5-2',
            code: '5.2',
            title: '电流环的磁矩',
            description: '平面载流线圈磁矩 μ = I·S·n、方向判定及外磁场中的磁力矩与磁势能。',
          },
          {
            id: 'sec-5-3',
            code: '5.3',
            title: '安培环路定理',
            description: '环路积分与穿过环路内代数电流的关系及对称性适用边界。',
          },
          {
            id: 'sec-5-4',
            code: '5.4',
            title: '洛伦兹力与霍尔效应',
            description: '运动电荷在磁场中的轨迹分解及霍尔电势高低判别。',
          },
        ],
      },
    ],
  },
  {
    id: 'course-la',
    title: '高等线性代数',
    subtitle: '线性变换、谱理论与矩阵分解',
    chapters: [
      {
        id: 'ch-la-6',
        code: '第六章',
        title: '特征值与不变子空间',
        sections: [
          {
            id: 'sec-la-6-1',
            code: '6.1',
            title: '特征多项式与重数关系',
            description: '从 ker(A - λI) 维度理解矩阵可对角化充要条件。',
          },
          {
            id: 'sec-la-6-2',
            code: '6.2',
            title: '特征向量的几何不变方向',
            description: '将矩阵乘法还原为空间形变，直观观察保持方向不变的特征轴。',
          },
        ],
      },
    ],
  },
];

export const INITIAL_THREADS: ConversationThread[] = [
  {
    id: 'th-5-2-concept',
    courseId: 'course-em',
    sectionId: 'sec-5-2',
    title: '磁矩定义、方向判定与右手螺旋直觉',
    pinned: true,
    timeBucket: '今天',
    updatedAt: '12 分钟前',
    syncStrategy: 'implicit_patch',
    remoteSessionLabel: 'chatgpt.com/c/67fe-9a21',
    sideChatMessages: [
      {
        id: 'sc-1',
        role: 'user',
        content: '右手螺旋定则只是人为硬性规定的口诀，还是在矢量积分上有严格对应的来源？',
        timestamp: '23:20',
      },
      {
        id: 'sc-2',
        role: 'assistant',
        provider: 'chatgpt-web',
        content:
          '不是孤立的口诀，它严格对应向量分析里的**有向面积分**（斯托克斯定理定向约定）：任意闭合曲线围成的有向面积矢量为 $\\vec{S} = \\frac{1}{2} \\oint_C \\vec{r} \\times d\\vec{l}$。当 $d\\vec{l}$ 取电流方向时，$\\vec{r} \\times d\\vec{l}$ 按右手叉乘自然指向大拇指方向，且推广到非平面扭曲线圈依然成立。',
        timestamp: '23:20',
      },
    ],
    messages: [
      {
        id: 'm-1',
        role: 'user',
        rawContent:
          '讲一下电流环的磁矩是怎么定义的？为什么一个标量电流乘以面积会变成一个垂直于线圈平面的矢量？最好配个示意图帮我建立直觉。',
        editedContent: null,
        includedInContext: true,
        timestamp: '23:18',
      },
      {
        id: 'm-2',
        role: 'assistant',
        provider: 'chatgpt-web',
        rawContent: `在电磁学中，当我们关心一个闭合载流线圈在**远场**产生的磁场，或者它在**外磁场中所受的整体转动效应**时，线圈的具体几何形状在领头阶不再重要，起决定性作用的是电流与面积的乘积——这就是**磁偶极矩**（简称**磁矩**）。

### 一、 为什么面积在物理里是一个矢量？

三维空间中，要唯一描述一小块平面的“朝向”，最简洁的方法是指定它的**单位法向量** $\\hat{n}$。对于面积为 $S$、通有恒定电流 $I$ 的平面单匝线圈，磁矩定义为：

$$\\vec{\\mu} = I S \\hat{n}$$

若是紧密绕制的 $N$ 匝平面线圈，则总磁矩为 $\\vec{\\mu} = N I S \\hat{n}$，单位为 $\\text{A}\\cdot\\text{m}^2$（或 $\\text{J/T}$）。

### 二、 电流环的磁矩与方向判定

法向量有上下两个方向，物理上约定用**右手螺旋定则**将电流环绕方向与 $\\hat{n}$ 唯一绑定：四指弯曲顺着电流 $I$ 的环绕方向，伸直的大拇指所指方向即为正法向 $\\hat{n}$（也就是磁矩 $\\vec{\\mu}$ 的方向）。`,
        editedContent: `在电磁学中，分析闭合载流线圈的**远场磁场**或它在**外磁场中所受的磁力矩**时，单看电流或面积都不完整，真正决定其偶极效应的核心物理量是**磁矩**（教材亦记作 $\\vec{p}_m$ 或 $\\vec{\\mu}$）。

### 一、 为什么“电流 × 面积”会构成垂直于平面的矢量？

三维空间中，一个平面线圈不仅有面积大小 $S$，还有空间的**摆放朝向**。唯一刻画平面朝向的方式就是它的**单位法向量** $\\hat{n}$。因此平面单匝载流线圈的磁矩定义为：

$$\\vec{\\mu} = I S \\hat{n} \\quad (N\\text{ 匝线圈则为 } \\vec{\\mu} = N I S \\hat{n})$$

单位为 $\\text{A}\\cdot\\text{m}^2$（等价于 $\\text{J/T}$）。

### 二、 电流环的磁矩与方向判定

平面法向有两个相反指向，物理上通过右手螺旋定则将环绕电流 $I$ 与正法向 $\\hat{n}$ 唯一锁定：右手四指顺着电流环绕方向弯曲，大拇指指向即为 $\\vec{\\mu}$ 的方向——它恰好与线圈中心轴线处的自生磁场 $\\vec{B}$ 方向一致。`,
        editSummary: '补充教材符号 p_m 对照并精简表述',
        includedInContext: true,
        timestamp: '23:19',
        visualWidget: {
          id: 'vw-mag-loop',
          type: 'magnetic-moment-loop',
          heading: '二、电流环的磁矩',
          caption:
            '电流沿环形导线流动，磁矩方向垂直于电流环所在平面，由右手定则确定。可调节下方滑块或反转电流方向实时观察。',
          sourceLabel: 'ChatGPT Web · 动态可视化组件',
        },
        annotations: [
          {
            id: 'ann-rhr',
            anchorText: '右手螺旋定则',
            note: '对应有向面积分 S = 1/2 ∮ r × dl，顺电流方向叉乘积自然垂直平面向上。',
          },
        ],
      },
      {
        id: 'm-3',
        role: 'user',
        rawContent: '顺便问下地球磁场的南北极和地理南北极是不是反的？指南针北极指北那地磁北极在哪？',
        editedContent: null,
        includedInContext: false,
        timestamp: '23:22',
      },
      {
        id: 'm-4',
        role: 'assistant',
        provider: 'chatgpt-web',
        rawContent:
          '是的，地理北极附近其实是**地磁南极（S 极）**，这样指南针的 N 极才会被吸引指向北方。',
        editedContent: null,
        includedInContext: false,
        timestamp: '23:22',
      },
      {
        id: 'm-5',
        role: 'user',
        rawContent:
          '如果线圈不是平面的（比如马鞍形折弯线圈），μ = I·S·n 这个定义还成立吗？让 Gemini 从严格数学定义上补充核验一下。',
        editedContent: null,
        includedInContext: true,
        timestamp: '23:25',
      },
      {
        id: 'm-6',
        role: 'assistant',
        provider: 'gemini-web',
        rawContent: `针对非平面闭合载流回路，$\\vec{\\mu} = I S \\hat{n}$ 不能直接套用单一平面法向，需回到磁矩的**一般线积分定义**：

$$\\vec{\\mu} = \\frac{1}{2} I \\oint_C \\vec{r} \\times d\\vec{l}$$

1. **与坐标原点选取无关**：只要回路 $C$ 闭合（$\\oint_C d\\vec{l} = \\vec{0}$），平移原点多出的项自动消去。
2. **三轴有向投影法（解题最实用）**：空间折弯线圈的总磁矩等于它在三个坐标平面上的**有向投影面积**分别乘以电流后的矢量和：
   $$\\vec{\\mu} = I (S_x \\hat{i} + S_y \\hat{j} + S_z \\hat{k})$$
3. **退化回平面情形**：当 $C$ 共面时，$\\frac{1}{2} \\oint_C \\vec{r} \\times d\\vec{l} = S \\hat{n}$，与上文 ChatGPT 的平面定义完全一致。`,
        editedContent: null,
        includedInContext: true,
        timestamp: '23:26',
      },
    ],
  },
  {
    id: 'th-5-2-derivation',
    courseId: 'course-em',
    sectionId: 'sec-5-2',
    title: '匀强磁场中磁力矩 τ = μ × B 与磁势能推导',
    pinned: false,
    timeBucket: '昨天',
    updatedAt: '昨天 21:40',
    syncStrategy: 'clean',
    remoteSessionLabel: 'chatgpt.com/c/67fe-b104',
    messages: [
      {
        id: 'm-d1',
        role: 'user',
        rawContent:
          '书上先用矩形线圈算了四条边的安培力得出 τ = μ × B，怎么证明对任意形状平面线圈在匀强磁场中都成立？',
        editedContent: null,
        includedInContext: true,
        timestamp: '21:32',
      },
      {
        id: 'm-d2',
        role: 'assistant',
        provider: 'merged',
        rawContent: `直接从安培力元 $d\\vec{F} = I d\\vec{l} \\times \\vec{B}$ 出发做矢量恒等变形即可严格证明。

### 一、 任意闭合线圈所受合外力与合力矩

在**匀强磁场** $\\vec{B} = \\text{const}$ 中，闭合回路合安培力必为零：
$$\\vec{F} = \\oint_C I d\\vec{l} \\times \\vec{B} = I \\left(\\oint_C d\\vec{l}\\right) \\times \\vec{B} = \\vec{0}$$
对任意原点取力矩积分并利用三重矢积恒等式化简即得：

$$\\vec{\\tau} = \\left(\\frac{1}{2} I \\oint_C \\vec{r} \\times d\\vec{l}\\right) \\times \\vec{B} = \\vec{\\mu} \\times \\vec{B}$$

### 二、 磁偶极子外场势能与平衡态

$$U(\\theta) = -\\vec{\\mu} \\cdot \\vec{B} = -\\mu B \\cos\\theta$$

* $\\theta = 0^\\circ$（$\\vec{\\mu} \\parallel \\vec{B}$ 同向）：$\\tau = 0$ 且势能最小，处于**稳定平衡**；
* $\\theta = 180^\\circ$（$\\vec{\\mu}$ 与 $\\vec{B}$ 反向）：$\\tau = 0$ 但势能最大，处于**非稳定平衡**。`,
        editedContent: null,
        includedInContext: true,
        timestamp: '21:35',
        visualWidget: {
          id: 'vw-torque',
          type: 'torque-dipole-field',
          heading: '磁力矩 τ = μ × B 与势能随夹角 θ 变化',
          caption: '拖动夹角 θ 滑块观察磁矩矢量 μ 所受恢复力矩及磁势能 U = -μB cosθ 曲线。',
          sourceLabel: 'ChatGPT + Gemini 融合定稿 · 交互组件',
        },
      },
    ],
  },
  {
    id: 'th-5-2-practice',
    courseId: 'course-em',
    sectionId: 'sec-5-2',
    title: '载流圆环翻转 180° 的外力做功符号辨析',
    pinned: false,
    timeBucket: '昨天',
    updatedAt: '昨天 22:15',
    syncStrategy: 'clean',
    remoteSessionLabel: 'gemini.google.com/app/9c3a',
    messages: [
      {
        id: 'm-p1',
        role: 'user',
        rawContent:
          '把载流圆环从稳定平衡位置缓慢翻转 180°（电源维持电流 I 不变），外力做功和磁场力做功分别是多少？',
        editedContent: null,
        includedInContext: true,
        timestamp: '22:10',
      },
      {
        id: 'm-p2',
        role: 'assistant',
        provider: 'gemini-web',
        rawContent: `在**恒流条件（$I = \\text{const}$）**下直接使用 $U_m = -\\mu B \\cos\\theta$：

* 初态（$\\theta_1 = 0^\\circ$）：$U_1 = -I S B$
* 末态（$\\theta_2 = 180^\\circ$）：$U_2 = +I S B$

准静态翻转动能增量为零：
$$W_{\\text{外}} = \\Delta U_m = +2 I S B, \\qquad W_{\\text{磁}} = -\\Delta U_m = -2 I S B$$`,
        editedContent: null,
        includedInContext: true,
        timestamp: '22:12',
      },
    ],
  },
  {
    id: 'th-5-1-biot',
    courseId: 'course-em',
    sectionId: 'sec-5-1',
    title: '有限长载流直导线积分中 θ₁ 与 θ₂ 的统一约定',
    pinned: true,
    timeBucket: '本周早些时候',
    updatedAt: '星期二',
    syncStrategy: 'clean',
    messages: [
      {
        id: 'm-51-1',
        role: 'user',
        rawContent: '直导线磁场积分结果有时写 cosθ₁ - cosθ₂，有时写 sinα₁ + sinα₂，怎么记最不容易代错正负号？',
        editedContent: null,
        includedInContext: true,
        timestamp: '19:40',
      },
      {
        id: 'm-51-2',
        role: 'assistant',
        provider: 'chatgpt-web',
        rawContent: `统一采用**电流正方向与位矢 $\\vec{r}$ 的夹角 $\\theta \\in (0, \\pi)$**：

$$B = \\frac{\\mu_0 I}{4\\pi a}(\\cos\\theta_1 - \\cos\\theta_2)$$

$\\theta_1$ 对应电流起点，$\\theta_2$ 对应电流终点，无论场点在导线正上方还是延长线外侧均无需分类凑符号。`,
        editedContent: null,
        includedInContext: true,
        timestamp: '19:41',
      },
    ],
  },
  {
    id: 'th-la-6-2-geo',
    courseId: 'course-la',
    sectionId: 'sec-la-6-2',
    title: '二维线性变换下的不变方向与剪切矩阵反例',
    pinned: false,
    timeBucket: '本周早些时候',
    updatedAt: '星期二',
    syncStrategy: 'clean',
    messages: [
      {
        id: 'm-la-1',
        role: 'user',
        rawContent: '怎么从几何画面上一眼看出哪些向量是矩阵 A 的特征向量？水平剪切矩阵为什么只有一个特征方向？',
        editedContent: null,
        includedInContext: true,
        timestamp: '16:10',
      },
      {
        id: 'm-la-2',
        role: 'assistant',
        provider: 'chatgpt-web',
        rawContent: `把矩阵 $A$ 看作对平面的线性形变：绝大多数向量 $\\vec{v}$ 经过 $A\\vec{v}$ 后都会偏离原本所在的直线；只有落在**特征子空间**上的向量变换后依然共线：

$$A\\vec{v} = \\lambda \\vec{v} \\quad (\\vec{v} \\neq \\vec{0})$$

水平剪切矩阵 $S = \\begin{pmatrix} 1 & k \\\\ 0 & 1 \\end{pmatrix}$（$k \\neq 0$）使所有带纵坐标分量的向量倾斜，唯独水平轴 $y=0$ 原地不动（$\\lambda = 1$）。`,
        editedContent: null,
        includedInContext: true,
        timestamp: '16:11',
        visualWidget: {
          id: 'vw-eigen',
          type: 'eigen-transform-2d',
          heading: '线性变换 A·v 与特征方向对照',
          caption: '旋转输入单位向量观察 Av 与 v 是否共线：重合时即命中特征轴。',
          sourceLabel: 'ChatGPT Web · 动态可视化组件',
        },
      },
    ],
  },
  {
    id: 'th-quick-1',
    courseId: null,
    sectionId: null,
    title: '拉格朗日乘数法为什么在极值点两个梯度必须共线',
    pinned: false,
    timeBucket: '今天',
    updatedAt: '今天 14:05',
    syncStrategy: 'clean',
    messages: [
      {
        id: 'm-q1',
        role: 'user',
        rawContent: '用等高线切线图像解释一下为什么 ∇f = λ∇g？',
        editedContent: null,
        includedInContext: true,
        timestamp: '14:04',
      },
      {
        id: 'm-q2',
        role: 'assistant',
        provider: 'chatgpt-web',
        rawContent: `沿着约束曲线 $g(x,y)=0$ 行走寻找 $f(x,y)$ 极值点时，若约束曲线横穿等高线 $f(x,y)=c$，继续往前走就能进入更高值等高线；因此在极值点两条曲线必然**相切**，法向量（即梯度 $\\nabla f$ 与 $\\nabla g$）必然共线：$\\nabla f = \\lambda \\nabla g$。`,
        editedContent: null,
        includedInContext: true,
        timestamp: '14:05',
      },
    ],
  },
  {
    id: 'th-quick-2',
    courseId: null,
    sectionId: null,
    title: '霍尔电压正负号与空穴导电的洛伦兹力方向',
    pinned: false,
    timeBucket: '昨天',
    updatedAt: '昨天',
    syncStrategy: 'clean',
    messages: [
      {
        id: 'm-q21',
        role: 'user',
        rawContent: '为什么电流方向和磁场方向都一样，P 型半导体和 N 型半导体的霍尔电势高低相反？',
        editedContent: null,
        includedInContext: true,
        timestamp: '18:20',
      },
      {
        id: 'm-q22',
        role: 'assistant',
        provider: 'gemini-web',
        rawContent: `因为电子带负电且向左漂移，空穴带正电且向右漂移，代入 $q\\vec{v} \\times \\vec{B}$ 负负得正，正负载流子偏向**同一侧面**，由此直接区分载流子电性。`,
        editedContent: null,
        includedInContext: true,
        timestamp: '18:21',
      },
    ],
  },
];
