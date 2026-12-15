package com.trace.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.req.ProjectArchiveQueryReq;
import com.trace.system.dto.req.ProjectArchiveReq;
import com.trace.system.dto.resp.ProjectArchiveResp;
import com.trace.system.entity.ProjectArchive;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.ProjectArchiveMapper;
import com.trace.system.service.ProjectArchiveService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.stream.Collectors;

/**
 * 项目档案业务服务实现类。
 * <p>
 * 基于MyBatis-Plus实现项目档案的分页检索、详情查询、编码唯一性校验与增删改操作。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ProjectArchiveServiceImpl implements ProjectArchiveService {

    private final ProjectArchiveMapper projectArchiveMapper;

    /**
     * 分页查询项目档案列表，按创建时间倒序排列。
     *
     * @param query 分页与筛选条件
     * @return 项目档案分页结果
     */
    @Override
    public IPage<ProjectArchiveResp> pageList(ProjectArchiveQueryReq query) {
        Page<ProjectArchive> page = new Page<>(query.getPageNum(), query.getPageSize());
        LambdaQueryWrapper<ProjectArchive> wrapper = new LambdaQueryWrapper<>();
        wrapper.like(StringUtils.hasText(query.getProjectCode()), ProjectArchive::getProjectCode, query.getProjectCode())
                .like(StringUtils.hasText(query.getProjectName()), ProjectArchive::getProjectName, query.getProjectName())
                .like(StringUtils.hasText(query.getOwner()), ProjectArchive::getOwner, query.getOwner())
                .eq(StringUtils.hasText(query.getStatus()), ProjectArchive::getStatus, query.getStatus())
                .orderByDesc(ProjectArchive::getCreateTime);
        IPage<ProjectArchive> result = projectArchiveMapper.selectPage(page, wrapper);
        IPage<ProjectArchiveResp> respPage = new Page<>(result.getCurrent(), result.getSize(), result.getTotal());
        respPage.setRecords(result.getRecords().stream()
                .map(this::toResp)
                .collect(Collectors.toList()));
        return respPage;
    }

    /**
     * 根据主键查询项目档案详情，数据不存在时抛出业务异常。
     *
     * @param id 项目档案主键
     * @return 项目档案详情
     */
    @Override
    public ProjectArchiveResp getDetail(Long id) {
        ProjectArchive entity = projectArchiveMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        return toResp(entity);
    }

    /**
     * 新增项目档案，写入前校验项目编码唯一性。
     *
     * @param req 项目档案新增请求
     * @return 新增记录主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public Long create(ProjectArchiveReq req) {
        checkCodeUnique(req.getProjectCode(), null);
        ProjectArchive entity = new ProjectArchive();
        BeanUtils.copyProperties(req, entity);
        projectArchiveMapper.insert(entity);
        log.info("新增项目档案，id为{}，编码为{}", entity.getId(), entity.getProjectCode());
        return entity.getId();
    }

    /**
     * 修改项目档案，校验记录存在性与项目编码唯一性。
     *
     * @param id  项目档案主键
     * @param req 项目档案修改请求
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void update(Long id, ProjectArchiveReq req) {
        ProjectArchive exist = projectArchiveMapper.selectById(id);
        if (exist == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        checkCodeUnique(req.getProjectCode(), id);
        BeanUtils.copyProperties(req, exist);
        exist.setId(id);
        projectArchiveMapper.updateById(exist);
        log.info("修改项目档案，id为{}", id);
    }

    /**
     * 根据主键逻辑删除项目档案。
     *
     * @param id 项目档案主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        if (projectArchiveMapper.selectById(id) == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        projectArchiveMapper.deleteById(id);
        log.info("删除项目档案，id为{}", id);
    }

    /**
     * 校验项目编码在未被删除的记录中唯一。
     *
     * @param code       待校验项目编码
     * @param excludeId  需要排除的主键，新增时传空
     */
    private void checkCodeUnique(String code, Long excludeId) {
        LambdaQueryWrapper<ProjectArchive> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(ProjectArchive::getProjectCode, code);
        if (excludeId != null) {
            wrapper.ne(ProjectArchive::getId, excludeId);
        }
        if (projectArchiveMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(ResultCode.DUPLICATE_CODE);
        }
    }

    /**
     * 将项目档案实体转换为响应对象。
     *
     * @param entity 项目档案实体
     * @return 项目档案响应对象
     */
    private ProjectArchiveResp toResp(ProjectArchive entity) {
        ProjectArchiveResp resp = new ProjectArchiveResp();
        BeanUtils.copyProperties(entity, resp);
        return resp;
    }
}
