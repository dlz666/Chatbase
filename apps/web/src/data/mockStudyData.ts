import type { ConversationThread, CourseNode } from '../types/study.ts';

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
          { id: 'sec-4-1', code: '4.1', title: '导体的静电平衡条件', description: '导体内部场强为零、等势体性质与静电屏蔽。' },
          { id: 'sec-4-2', code: '4.2', title: '电偶极子在外电场中的力矩与能量', description: '偶极矩定义 p = q·l 与磁偶极矩类比。' },
        ],
      },
      {
        id: 'ch-5',
        code: '第五章',
        title: '恒定磁场与磁介质',
        sections: [
          { id: 'sec-5-1', code: '5.1', title: '毕奥-萨伐尔定律', description: '电流元 dB 叉乘结构与有限长直导线积分。' },
          { id: 'sec-5-2', code: '5.2', title: '电流环的磁矩', description: '载流线圈磁矩 μ = I·S·n、方向判定及外磁场磁力矩与势能。' },
          { id: 'sec-5-3', code: '5.3', title: '安培环路定理', description: '环路积分与代数电流关系及对称性边界。' },
          { id: 'sec-5-4', code: '5.4', title: '洛伦兹力与霍尔效应', description: '运动电荷轨迹分解与霍尔电势判别。' },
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
          { id: 'sec-la-6-1', code: '6.1', title: '特征多项式与重数关系', description: '从 ker(A - λI) 维度理解可对角化充要条件。' },
          { id: 'sec-la-6-2', code: '6.2', title: '特征向量的几何不变方向', description: '将矩阵乘法还原为空间形变，观察不变特征轴。' },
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
    sideChatMessages: [
      { id: 'sc-1', role: 'user', content: '右手螺旋定则只是人为规定的口诀，还是在矢量积分上有严格来源？', timestamp: '23:20' },
      {
        id: 'sc-2',
        role: 'assistant',
        provider: 'chatgpt-web',
        content: '它严格对应有向面积分（斯托克斯定理定向约定）：$\\vec{S} = \\frac{1}{2} \\oint_C \\vec{r} \\times d\\vec{l}$。',
        timestamp: '23:20',
      },
    ],
    messages: [
      { id: 'm-1', role: 'user', rawContent: '讲一下电流环的磁矩是怎么定义的？为什么标量电流乘面积会变成垂直于平面的矢量？', editedContent: null, includedInContext: true, timestamp: '23:18' },
      {
        id: 'm-2',
        role: 'assistant',
        provider: 'chatgpt-web',
        rawContent: '平面单匝载流线圈的磁矩定义为：$$\\vec{\\mu} = I S \\hat{n}$$ 法向由右手螺旋定则确定。',
        editedContent: '分析闭合载流线圈的远场磁场或外磁场磁力矩时，核心物理量是**磁矩**（$\\vec{p}_m$ 或 $\\vec{\\mu}$）：\n\n$$\\vec{\\mu} = I S \\hat{n} \\quad (N\\text{ 匝则为 } \\vec{\\mu} = N I S \\hat{n})$$\n\n法向由右手螺旋定则锁定，与线圈中心轴线自生磁场 $\\vec{B}$ 同向。',
        includedInContext: true,
        timestamp: '23:19',
        annotations: [{ id: 'ann-rhr', anchorText: '右手螺旋定则', note: '对应有向面积分 S = 1/2 ∮ r × dl。' }],
      },
      { id: 'm-3', role: 'user', rawContent: '顺便问下地磁南北极和地理南北极是反的吗？', editedContent: null, includedInContext: false, timestamp: '23:22' },
      { id: 'm-4', role: 'assistant', provider: 'chatgpt-web', rawContent: '是的，地理北极附近其实是**地磁南极（S 极）**。', editedContent: null, includedInContext: false, timestamp: '23:22' },
      { id: 'm-5', role: 'user', rawContent: '非平面折弯线圈的磁矩定义还成立吗？', editedContent: null, includedInContext: true, timestamp: '23:25' },
      {
        id: 'm-6',
        role: 'assistant',
        provider: 'gemini-web',
        rawContent: '需回到一般线积分定义：$$\\vec{\\mu} = \\frac{1}{2} I \\oint_C \\vec{r} \\times d\\vec{l} = I (S_x \\hat{i} + S_y \\hat{j} + S_z \\hat{k})$$',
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
    messages: [
      { id: 'm-d1', role: 'user', rawContent: '如何证明任意形状平面线圈在匀强磁场中都满足 τ = μ × B？', editedContent: null, includedInContext: true, timestamp: '21:32' },
      { id: 'm-d2', role: 'assistant', provider: 'merged', rawContent: '由安培力元 $d\\vec{F} = I d\\vec{l} \\times \\vec{B}$ 积分得合力为零，合力矩为 $$\\vec{\\tau} = \\vec{\\mu} \\times \\vec{B}, \\quad U(\\theta) = -\\vec{\\mu} \\cdot \\vec{B}$$', editedContent: null, includedInContext: true, timestamp: '21:35' },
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
    messages: [
      { id: 'm-p1', role: 'user', rawContent: '恒流圆环从稳定平衡翻转 180°，外力做功和磁场力做功分别是多少？', editedContent: null, includedInContext: true, timestamp: '22:10' },
      { id: 'm-p2', role: 'assistant', provider: 'gemini-web', rawContent: '恒流条件下 $W_{\\text{外}} = \\Delta U_m = +2 I S B$，$W_{\\text{磁}} = -2 I S B$。', editedContent: null, includedInContext: true, timestamp: '22:12' },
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
      { id: 'm-51-1', role: 'user', rawContent: '直导线磁场积分 cosθ₁ - cosθ₂ 怎么记不易错号？', editedContent: null, includedInContext: true, timestamp: '19:40' },
      { id: 'm-51-2', role: 'assistant', provider: 'chatgpt-web', rawContent: '统一取电流正方向与位矢 $\\vec{r}$ 夹角 $\\theta \\in (0, \\pi)$：$$B = \\frac{\\mu_0 I}{4\\pi a}(\\cos\\theta_1 - \\cos\\theta_2)$$', editedContent: null, includedInContext: true, timestamp: '19:41' },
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
      { id: 'm-la-1', role: 'user', rawContent: '水平剪切矩阵为什么只有一个特征方向？', editedContent: null, includedInContext: true, timestamp: '16:10' },
      { id: 'm-la-2', role: 'assistant', provider: 'chatgpt-web', rawContent: '满足 $A\\vec{v} = \\lambda\\vec{v}$ 的只有水平轴 $y=0$（$\\lambda = 1$）。', editedContent: null, includedInContext: true, timestamp: '16:11' },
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
      { id: 'm-q1', role: 'user', rawContent: '用等高线切线解释为什么 ∇f = λ∇g？', editedContent: null, includedInContext: true, timestamp: '14:04' },
      { id: 'm-q2', role: 'assistant', provider: 'chatgpt-web', rawContent: '极值点处约束曲线与等高线相切，故法向量（梯度）共线：$\\nabla f = \\lambda \\nabla g$。', editedContent: null, includedInContext: true, timestamp: '14:05' },
    ],
  },
  {
    id: 'th-quick-2',
    courseId: null,
    sectionId: null,
    title: '霍尔电压正负号与空穴导电的洛伦兹力方向',
    pinned: false,
    timeBucket: '昨天',
    updatedAt: '昨天 18:21',
    syncStrategy: 'clean',
    messages: [
      { id: 'm-q21', role: 'user', rawContent: '为什么 P 型和 N 型半导体的霍尔电势高低相反？', editedContent: null, includedInContext: true, timestamp: '18:20' },
      { id: 'm-q22', role: 'assistant', provider: 'gemini-web', rawContent: '电子带负电且反向漂移，代入 $q\\vec{v} \\times \\vec{B}$ 偏向同一侧面，故正负电势相反。', editedContent: null, includedInContext: true, timestamp: '18:21' },
    ],
  },
];
