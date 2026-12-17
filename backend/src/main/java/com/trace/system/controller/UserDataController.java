package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.dto.sync.UserDataBatchReq;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.dto.sync.UserDataSaveReq;
import com.trace.system.service.UserDataService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 前端本地数据同步接口控制器。
 * <p>
 * 让本地开发地址与 Docker 部署地址共享同一份项目、档案、模型配置与助手对话数据。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/user-data")
@RequiredArgsConstructor
@Validated
@Tag(name = "本地数据同步", description = "项目/档案/模型配置/助手对话的服务端同步存储")
public class UserDataController {

    private final UserDataService userDataService;

    /**
     * 拉取全部已同步数据。
     *
     * @return 数据项列表
     */
    @GetMapping
    @Operation(summary = "拉取全部已同步数据")
    public Result<List<UserDataItem>> listAll() {
        return Result.success(userDataService.listAll());
    }

    /**
     * 仅返回各数据项的更新时间（轻量轮询用）：后端 GitHub 定时轮询追加新提交后，
     * 前端据此判断是否需要拉取完整档案，避免每次拉全量 payload。
     *
     * @return key + updatedAt 列表
     */
    @GetMapping("/meta")
    @Operation(summary = "同步元数据（仅 key 与更新时间）")
    public Result<List<Map<String, Object>>> meta() {
        return Result.success(userDataService.listMeta());
    }

    /**
     * 读取单个数据项（前端关键写操作落库后的回读校验用）。
     *
     * @param key 存储键
     * @return 数据项；不存在时 data 为 null
     */
    @GetMapping("/{key}")
    @Operation(summary = "读取单个数据项（回读校验）")
    public Result<UserDataItem> get(@PathVariable("key") String key) {
        return Result.success(userDataService.get(key));
    }

    /**
     * 保存单个数据项。
     *
     * @param key 存储键
     * @param req 保存请求
     * @return 保存后的数据项
     */
    @PutMapping("/{key}")
    @Operation(summary = "保存单个数据项")
    public Result<UserDataItem> save(@PathVariable("key") String key, @RequestBody UserDataSaveReq req) {
        return Result.success(userDataService.save(key, req));
    }

    /**
     * 批量保存数据项。
     *
     * @param req 批量保存请求
     * @return 实际保存条数
     */
    @PostMapping("/batch")
    @Operation(summary = "批量保存数据项")
    public Result<Integer> saveBatch(@RequestBody UserDataBatchReq req) {
        return Result.success(userDataService.saveBatch(req));
    }

    /**
     * 删除数据项。
     *
     * @param key 存储键
     * @return 操作结果
     */
    @DeleteMapping("/{key}")
    @Operation(summary = "删除数据项")
    public Result<Void> delete(@PathVariable("key") String key) {
        userDataService.delete(key);
        return Result.success();
    }
}
