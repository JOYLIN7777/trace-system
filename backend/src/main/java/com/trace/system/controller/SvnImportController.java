package com.trace.system.controller;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.trace.system.common.Result;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SVN 地址导入：后端调用 svn checkout 拉取远程工作副本，前端复用本地源码扫描逻辑。
 * 会话按 sessionId 隔离，文件读取限定在会话目录内，防止路径穿越。
 */
@Slf4j
@RestController
@RequestMapping("/api/v1/svn")
@Tag(name = "SVN导入", description = "从SVN地址拉取项目源码")
public class SvnImportController {

    /** checkout 临时目录根路径 */
    @Value("${trace.svn.temp-dir:/tmp/trace-svn-import}")
    private String tempDir;

    /** 会话：sessionId -> 工作副本根目录 */
    private final Map<String, Path> sessions = new ConcurrentHashMap<>();

    /** checkout 请求 */
    @Data
    public static class CheckoutReq {
        private String url;
        private String username;
        private String password;
    }

    /** checkout 响应 */
    @Data
    public static class CheckoutResp {
        private String sessionId;
        private List<String> paths;
        private int fileCount;
    }

    /**
     * 从 SVN 地址 checkout 到临时目录，返回相对路径清单。
     */
    @PostMapping("/checkout")
    @Operation(summary = "SVN地址checkout")
    public Result<CheckoutResp> checkout(@RequestBody CheckoutReq req) {
        if (req.getUrl() == null || req.getUrl().isBlank()) {
            throw new IllegalArgumentException("SVN 地址不能为空");
        }
        final String url = req.getUrl().trim();
        // 仅允许常见 SVN 协议，防止命令注入
        if (!url.matches("(?i)^(svn|http|https|svn\\+ssh)://[A-Za-z0-9._~:/?#\\[\\]@!$&'()*+,;=%-]+$")) {
            throw new IllegalArgumentException("SVN 地址格式不合法");
        }
        try {
            String sessionId = UUID.randomUUID().toString().replace("-", "");
            Path root = Paths.get(tempDir, sessionId).toAbsolutePath().normalize();
            Files.createDirectories(root);

            List<String> cmd = new ArrayList<>();
            cmd.add("svn");
            cmd.add("checkout");
            cmd.add("--non-interactive");
            cmd.add("--depth");
            cmd.add("infinity");
            if (req.getUsername() != null && !req.getUsername().isBlank()) {
                cmd.add("--username"); cmd.add(req.getUsername().trim());
            }
            if (req.getPassword() != null && !req.getPassword().isBlank()) {
                cmd.add("--password"); cmd.add(req.getPassword());
            }
            cmd.add(url);
            cmd.add(root.toString());

            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.redirectErrorStream(true);
            Process proc = pb.start();
            String output = new String(proc.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            int code = proc.waitFor();
            if (code != 0) {
                log.warn("SVN checkout 失败: {}", output.length() > 500 ? output.substring(0, 500) : output);
                deleteRecursively(root);
                throw new IllegalStateException("SVN checkout 失败：" + tail(output, 300));
            }

            List<String> paths = new ArrayList<>();
            try (var stream = Files.walk(root)) {
                stream.filter(Files::isRegularFile).forEach(p -> {
                    // 跳过 .svn 元数据与常见构建目录
                    String rel = root.relativize(p).toString().replace('\\', '/');
                    if (rel.startsWith(".svn/") || rel.contains("/.svn/")) return;
                    if (isIgnored(rel)) return;
                    paths.add(rel);
                });
            }
            paths.sort(String::compareTo);
            sessions.put(sessionId, root);
            log.info("SVN checkout 成功: url={} session={} files={}", url, sessionId, paths.size());

            CheckoutResp resp = new CheckoutResp();
            resp.setSessionId(sessionId);
            resp.setPaths(paths);
            resp.setFileCount(paths.size());
            return Result.success(resp);
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("SVN checkout 被中断", e);
        } catch (Exception e) {
            log.error("SVN checkout 异常", e);
            throw new IllegalStateException("SVN checkout 失败：" + e.getMessage(), e);
        }
    }

    /**
     * 读取会话内指定文件内容。路径必须在会话目录内。
     */
    @GetMapping("/file")
    @Operation(summary = "读取SVN会话内文件")
    public Result<String> readFile(@RequestParam String sessionId, @RequestParam String path) {
        Path root = sessions.get(sessionId);
        if (root == null) throw new IllegalArgumentException("会话不存在或已过期");
        Path target = root.resolve(path).normalize();
        if (!target.startsWith(root)) throw new IllegalArgumentException("非法文件路径");
        if (!Files.isRegularFile(target)) throw new IllegalArgumentException("文件不存在");
        try {
            String content = Files.readString(target, StandardCharsets.UTF_8);
            // 二进制或超大文件截断
            return Result.success(content.length() > 500_000 ? content.substring(0, 500_000) : content);
        } catch (IOException e) {
            throw new IllegalStateException("读取文件失败：" + e.getMessage(), e);
        }
    }

    /**
     * 结束会话并清理临时文件。
     */
    @DeleteMapping("/session/{sessionId}")
    @Operation(summary = "清理SVN会话")
    public Result<Void> closeSession(@PathVariable String sessionId) {
        Path root = sessions.remove(sessionId);
        if (root != null) deleteRecursively(root);
        return Result.success(null);
    }

    private static boolean isIgnored(String rel) {
        String lower = rel.toLowerCase();
        return lower.contains("node_modules/") || lower.contains("target/") || lower.contains("dist/")
                || lower.contains("build/") || lower.contains(".idea/") || lower.contains(".git/");
    }

    private static String tail(String s, int n) {
        return s.length() <= n ? s : s.substring(s.length() - n);
    }

    private static void deleteRecursively(Path root) {
        try (var stream = Files.walk(root)) {
            stream.sorted((a, b) -> b.getNameCount() - a.getNameCount()).forEach(p -> {
                try { Files.deleteIfExists(p); } catch (IOException ignored) { }
            });
        } catch (IOException ignored) { }
    }
}
