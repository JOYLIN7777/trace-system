package com.trace.system.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.trace.system.common.Result;
import com.trace.system.dto.req.InterfaceArchiveQueryReq;
import com.trace.system.dto.req.InterfaceArchiveReq;
import com.trace.system.dto.resp.InterfaceArchiveResp;
import com.trace.system.service.InterfaceArchiveService;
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
 * 接口档案接口控制器。
 * <p>
 * 对外提供接口档案的分页列表、详情、新增、修改与删除接口。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/interfaces")
@RequiredArgsConstructor
@Validated
@Tag(name = "接口档案管理", description = "接口档案的分页查询、详情、新增、修改与删除")
public class InterfaceArchiveController {

    private final InterfaceArchiveService interfaceArchiveService;

    /**
     * 分页查询接口档案列表。
     *
     * @param query 分页与筛选条件
     * @return 接口档案分页结果
     */
    @GetMapping("/page")
    @Operation(summary = "分页查询接口档案列表")
    public Result<IPage<InterfaceArchiveResp>> page(@Valid InterfaceArchiveQueryReq query) {
        return Result.success(interfaceArchiveService.pageList(query));
    }

    /**
     * 根据主键查询接口档案详情。
     *
     * @param id 接口档案主键
     * @return 接口档案详情
     */
    @GetMapping("/{id}")
    @Operation(summary = "查询接口档案详情")
    public Result<InterfaceArchiveResp> detail(@PathVariable("id") Long id) {
        return Result.success(interfaceArchiveService.getDetail(id));
    }

    /**
     * 新增接口档案。
     *
     * @param req 接口档案新增请求
     * @return 新增记录主键
     */
    @PostMapping
    @Operation(summary = "新增接口档案")
    public Result<Long> create(@Valid @RequestBody InterfaceArchiveReq req) {
        return Result.success(interfaceArchiveService.create(req));
    }

    /**
     * 修改接口档案。
     *
     * @param id  接口档案主键
     * @param req 接口档案修改请求
     * @return 操作结果
     */
    @PutMapping("/{id}")
    @Operation(summary = "修改接口档案")
    public Result<Void> update(@PathVariable("id") Long id, @Valid @RequestBody InterfaceArchiveReq req) {
        interfaceArchiveService.update(id, req);
        return Result.success();
    }

    /**
     * 删除接口档案。
     *
     * @param id 接口档案主键
     * @return 操作结果
     */
    @DeleteMapping("/{id}")
    @Operation(summary = "删除接口档案")
    public Result<Void> delete(@PathVariable("id") Long id) {
        interfaceArchiveService.delete(id);
        return Result.success();
    }
}
