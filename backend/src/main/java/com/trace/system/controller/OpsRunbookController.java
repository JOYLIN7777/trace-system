package com.trace.system.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.trace.system.common.Result;
import com.trace.system.dto.req.OpsRunbookQueryReq;
import com.trace.system.dto.req.OpsRunbookReq;
import com.trace.system.dto.resp.OpsRunbookResp;
import com.trace.system.service.OpsRunbookService;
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
 * 运维手册接口控制器。
 * <p>
 * 对外提供运维手册的分页列表、详情、新增、修改与删除接口。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/runbooks")
@RequiredArgsConstructor
@Validated
@Tag(name = "运维手册管理", description = "运维手册的分页查询、详情、新增、修改与删除")
public class OpsRunbookController {

    private final OpsRunbookService opsRunbookService;

    /**
     * 分页查询运维手册列表。
     *
     * @param query 分页与筛选条件
     * @return 运维手册分页结果
     */
    @GetMapping("/page")
    @Operation(summary = "分页查询运维手册列表")
    public Result<IPage<OpsRunbookResp>> page(@Valid OpsRunbookQueryReq query) {
        return Result.success(opsRunbookService.pageList(query));
    }

    /**
     * 根据主键查询运维手册详情。
     *
     * @param id 运维手册主键
     * @return 运维手册详情
     */
    @GetMapping("/{id}")
    @Operation(summary = "查询运维手册详情")
    public Result<OpsRunbookResp> detail(@PathVariable("id") Long id) {
        return Result.success(opsRunbookService.getDetail(id));
    }

    /**
     * 新增运维手册。
     *
     * @param req 运维手册新增请求
     * @return 新增记录主键
     */
    @PostMapping
    @Operation(summary = "新增运维手册")
    public Result<Long> create(@Valid @RequestBody OpsRunbookReq req) {
        return Result.success(opsRunbookService.create(req));
    }

    /**
     * 修改运维手册。
     *
     * @param id  运维手册主键
     * @param req 运维手册修改请求
     * @return 操作结果
     */
    @PutMapping("/{id}")
    @Operation(summary = "修改运维手册")
    public Result<Void> update(@PathVariable("id") Long id, @Valid @RequestBody OpsRunbookReq req) {
        opsRunbookService.update(id, req);
        return Result.success();
    }

    /**
     * 删除运维手册。
     *
     * @param id 运维手册主键
     * @return 操作结果
     */
    @DeleteMapping("/{id}")
    @Operation(summary = "删除运维手册")
    public Result<Void> delete(@PathVariable("id") Long id) {
        opsRunbookService.delete(id);
        return Result.success();
    }
}
