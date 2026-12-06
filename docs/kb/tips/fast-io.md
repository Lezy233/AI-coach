# C++ IO 优化

- id: tip-fast-io
- tag: C++, 常数优化, 输入输出

在 `main` 开头写下面这一行，可以同时去掉 C 与 C++ 的流同步开销

```cpp
std::cin.tie(nullptr)->sync_with_stdio(false);
```

同时可以使用 `"\n"` 代替 `std::endl` 进行换行

但要注意副作用：关同步之后不能再混用 `scanf` / `printf`，否则缓冲区各自独立，可能出现读入错位；同一份代码里只能二选一。

[原理：基于流的 I/O | OI-wiki](https://oi-wiki.org/contest/io/#%E5%9F%BA%E4%BA%8E%E6%B5%81%E7%9A%84-io)
