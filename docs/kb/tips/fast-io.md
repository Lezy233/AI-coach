# C++ 关同步放宽输入：cin.tie(nullptr) 与 sync_with_stdio(false)

- id: tip-fast-io
- tag: C++, 常数优化, 输入输出

在 `main` 开头写下面两行，可以同时去掉 C 与 C++ 的流同步开销、以及 `cin` 每次读取前 flush `cout` 的开销：

```cpp
ios::sync_with_stdio(false);
cin.tie(nullptr);
```

数据量上到 `1e5` 量级时，这一步常常就能把 TLE 变成 AC。

但要注意副作用：关同步之后不能再混用 `scanf` / `printf`，否则缓冲区各自独立，可能出现读入错位；同一份代码里只能二选一。
