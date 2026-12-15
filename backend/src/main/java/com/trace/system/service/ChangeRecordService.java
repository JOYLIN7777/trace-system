package com.trace.system.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.trace.system.dto.req.ChangeRecordQueryReq;
import com.trace.system.dto.req.ChangeRecordReq;
import com.trace.system.dto.resp.ChangeRecordResp;

/**
 * 变更记录业务服务接口。
 * <p>
 * 定义变更记录的分页查询、详情查询、新增、修改与删除能力。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
public interface ChangeRecordService {

    /**
     * 分页查询变更记录列表。
     *
     * @param query 分页与筛选条件
     * @return 变更记录分页结果
     */
    IPage<ChangeRecordResp> pageList(ChangeRecordQueryReq query);

    /**
     * 根据主键查询变更记录详情。
     *
     * @param id 变更记录主键
     * @return 变更记录详情
     */
    ChangeRecordResp getDetail(Long id);

    /**
     * 新增变更记录。
     *
     * @param req 变更记录新增请求
     * @return 新增记录主键
     */
    Long create(ChangeRecordReq req);

    /**
     * 修改变更记录。
     *
     * @param id  变更记录主键
     * @param req 变更记录修改请求
     */
    void update(Long id, ChangeRecordReq req);

    /**
     * 根据主键删除变更记录。
     *
     * @param id 变更记录主键
     */
    void delete(Long id);
}
