package com.trace.system.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.trace.system.common.Result;
import com.trace.system.dto.req.ChangeRecordQueryReq;
import com.trace.system.dto.req.ChangeRecordReq;
import com.trace.system.dto.resp.ChangeRecordResp;
import com.trace.system.service.ChangeRecordService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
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

/**
 * 变更记录接口控制器。
 * <p>
 * 对外提供变更记录的分页列表、详情、新增、修改与删除接口。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/changes")
@RequiredArgsConstructor
@Validated
@Tag(name = "变更记录管理", description = "变更记录的分页查询、详情、新增、修改与删除")
public class ChangeRecordController {

    private final ChangeRecordService changeRecordService;

    /**
     * 分页查询变更记录列表。
     *
     * @param query 分页与筛选条件
     * @return 变更记录分页结果
     */
    @GetMapping("/page")
    @Operation(summary = "分页查询变更记录列表")
    public Result<IPage<ChangeRecordResp>> page(@Valid ChangeRecordQueryReq query) {
        return Result.success(changeRecordService.pageList(query));
    }

    /**
     * 根据主键查询变更记录详情。
     *
     * @param id 变更记录主键
     * @return 变更记录详情
     */
    @GetMapping("/{id}")
    @Operation(summary = "查询变更记录详情")
    public Result<ChangeRecordResp> detail(@PathVariable("id") Long id) {
        return Result.success(changeRecordService.getDetail(id));
    }

    /**
     * 新增变更记录。
     *
     * @param req 变更记录新增请求
     * @return 新增记录主键
     */
    @PostMapping
    @Operation(summary = "新增变更记录")
    public Result<Long> create(@Valid @RequestBody ChangeRecordReq req) {
        return Result.success(changeRecordService.create(req));
    }

    /**
     * 修改变更记录。
     *
     * @param id  变更记录主键
     * @param req 变更记录修改请求
     * @return 操作结果
     */
    @PutMapping("/{id}")
    @Operation(summary = "修改变更记录")
    public Result<Void> update(@PathVariable("id") Long id, @Valid @RequestBody ChangeRecordReq req) {
        changeRecordService.update(id, req);
        return Result.success();
    }

    /**
     * 删除变更记录。
     *
     * @param id 变更记录主键
     * @return 操作结果
     */
    @DeleteMapping("/{id}")
    @Operation(summary = "删除变更记录")
    public Result<Void> delete(@PathVariable("id") Long id) {
        changeRecordService.delete(id);
        return Result.success();
    }
}
