# 适合 XCPC 的 C++ 语法糖速查

- id: tip-cpp-sugar
- tag: C++, 语法糖, STL

这些写法不改变复杂度，只减少样板代码和常数开销。默认按 C++17 讲，绝大多数评测机都支持。

## 结构化绑定

一次拆开 pair、tuple 或 map 的迭代器，省掉 `.first` / `.second`：

```cpp
std::vector<std::pair<int, int>> edges(n);
for (const auto &[u, v] : edges) {
    // 加引用才不会每个元素拷贝一次
}

std::map<int, int> cnt;
for (const auto &[key, val] : cnt) {
    // 注意 key 是 const，改不了
}

std::set<int> s;
auto [it, inserted] = s.insert(x);   // C++17 的插入返回值
```

## lambda 递归

把自身作为参数传进去，避开 `std::function` 的类型擦除开销：

```cpp
auto dfs = [&](auto &&self, int u) -> void {
    vis[u] = true;
    for (int v : g[u]) {
        if (!vis[v]) self(self, v);
    }
};
dfs(dfs, 1);
```

有返回值时必须显式写返回类型，否则 `auto` 在推导时会撞上对自身的调用：

```cpp
auto fib = [&](auto &&self, int n) -> long long {
    if (n <= 1) return n;
    return self(self, n - 1) + self(self, n - 2);
};
```

## if 初始化语句

把查找和判断收进同一个作用域，迭代器不会泄漏到外面：

```cpp
if (auto it = mp.find(x); it != mp.end()) {
    ans = it->second;
}
```

## 原位构造与常用 STL 速写

```cpp
std::vector<std::pair<int, int>> g[N];
g[u].emplace_back(v, w);   // 直接在容器里构造，省一个临时 pair

std::vector<int> a(n);
std::iota(a.begin(), a.end(), 0);   // 0, 1, ..., n-1

long long sum = std::accumulate(a.begin(), a.end(), 0LL);  // 初值必须带 LL
auto mx = *std::max_element(a.begin(), a.end());
std::sort(a.begin(), a.end());

// 小根堆：默认的 priority_queue 是大根堆
std::priority_queue<int, std::vector<int>, std::greater<int>> pq;

std::tie(a, b) = std::pair{b, a};   // 不解构也能一次交换多个变量
```

## 位运算与防溢出

```cpp
int c = __builtin_popcount(x);        // int 版本；long long 用 popcountll
int hi = 31 - __builtin_clz(x);       // x 必须 > 0，传 0 是未定义行为
__int128 big = (__int128)a * b;       // 乘法防溢出，输出要自己写函数
```

## 别踩的坑

- `for (auto x : v)` 每次都拷贝，遍历大容器一律写 `const auto &`；
- `accumulate` 的初值写 `0` 会让整条加法链在 `int` 上溢出，写 `0LL`；
- 结构化绑定拿到的 `map` key 是只读的，想改 key 只能删了重插；
- 递归 lambda 忘了写 `-> 类型`，报错信息通常指向 `auto`，不容易一眼看出；
- 深度递归时把 lambda 存进 `std::function` 会明显变慢，热路径用上面的 `self` 写法。
