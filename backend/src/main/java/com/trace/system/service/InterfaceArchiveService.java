package com.trace.system.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.trace.system.dto.req.InterfaceArchiveQueryReq;
import com.trace.system.dto.req.InterfaceArchiveReq;
import com.trace.system.dto.resp.InterfaceArchiveResp;

/**
 * 接口档案业务服务接口。
 * <p>
 * 定义接口档案的分页查询、详情查询、新增、修改与删除能力。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
public interface InterfaceArchiveService {

    /**
     * 分页查询接口档案列表。
     *
     * @param query 分页与筛选条件
     * @return 接口档案分页结果
     */
    IPage<InterfaceArchiveResp> pageList(InterfaceArchiveQueryReq query);

    /**
     * 根据主键查询接口档案详情。
     *
     * @param id 接口档案主键
     * @return 接口档案详情
     */
    InterfaceArchiveResp getDetail(Long id);

    /**
     * 新增接口档案。
     *
     * @param req 接口档案新增请求
     * @return 新增记录主键
     */
    Long create(InterfaceArchiveReq req);

    /**
     * 修改接口档案。
     *
     * @param id  接口档案主键
     * @param req 接口档案修改请求
     */
    void update(Long id, InterfaceArchiveReq req);

    /**
     * 根据主键删除接口档案。
     *
     * @param id 接口档案主键
     */
    void delete(Long id);
}
