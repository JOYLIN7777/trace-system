package com.trace.system.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.trace.system.dto.req.ProjectArchiveQueryReq;
import com.trace.system.dto.req.ProjectArchiveReq;
import com.trace.system.dto.resp.ProjectArchiveResp;

/**
 * 项目档案业务服务接口。
 * <p>
 * 定义项目档案的分页查询、详情查询、新增、修改与删除能力。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
public interface ProjectArchiveService {

    /**
     * 分页查询项目档案列表。
     *
     * @param query 分页与筛选条件
     * @return 项目档案分页结果
     */
    IPage<ProjectArchiveResp> pageList(ProjectArchiveQueryReq query);

    /**
     * 根据主键查询项目档案详情。
     *
     * @param id 项目档案主键
     * @return 项目档案详情
     */
    ProjectArchiveResp getDetail(Long id);

    /**
     * 新增项目档案。
     *
     * @param req 项目档案新增请求
     * @return 新增记录主键
     */
    Long create(ProjectArchiveReq req);

    /**
     * 修改项目档案。
     *
     * @param id  项目档案主键
     * @param req 项目档案修改请求
     */
    void update(Long id, ProjectArchiveReq req);

    /**
     * 根据主键删除项目档案。
     *
     * @param id 项目档案主键
     */
    void delete(Long id);
}
