package com.trace.system.service;

import com.trace.system.dto.sync.UserDataBatchReq;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.dto.sync.UserDataSaveReq;
import com.trace.system.mapper.UserDataStoreMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 前端本地数据（项目 / 档案 / 模型配置 / 助手对话等）的服务端同步服务。
 * <p>
 * 以键值形式保存在 user_data_store 表：不同访问地址（localhost:5173 与 localhost:8088）
 * 都读写同一份服务端数据，解决 localStorage 按 origin 隔离导致的数据不一致。
 * 全部 SQL 收敛在 UserDataStoreMapper（mapper-xml）中。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Service
@RequiredArgsConstructor
public class UserDataService {

    private final UserDataStoreMapper userDataStoreMapper;

    /**
     * 查询全部数据项。
     *
     * @return 数据项列表
     */
    public List<UserDataItem> listAll() {
        return userDataStoreMapper.selectAll();
    }

    /**
     * 查询单个数据项。
     *
     * @param key 存储键
     * @return 数据项，不存在时返回 null
     */
    public UserDataItem get(String key) {
        return userDataStoreMapper.selectByKey(key);
    }

    /** 仅返回 key + 更新时间，供前端判断服务端是否有新数据（后端 GitHub 轮询写入后使用） */
    public List<Map<String, Object>> listMeta() {
        return userDataStoreMapper.selectMeta();
    }

    /**
     * 保存（新增或覆盖）单个数据项。
     *
     * @param key 存储键
     * @param req 保存请求
     * @return 保存后的数据项
     */
    public UserDataItem save(String key, UserDataSaveReq req) {
        long ts = req.getUpdatedAt() != null ? req.getUpdatedAt() : System.currentTimeMillis();
        String payload = req.getPayload() == null ? "" : req.getPayload();
        userDataStoreMapper.upsert(key, payload, ts);
        return new UserDataItem(key, payload, ts);
    }

    /**
     * 批量保存数据项。
     *
     * @param req 批量保存请求
     * @return 实际保存条数
     */
    @Transactional(rollbackFor = Exception.class)
    public int saveBatch(UserDataBatchReq req) {
        if (req == null || req.getItems() == null || req.getItems().isEmpty()) {
            return 0;
        }
        List<UserDataItem> items = new ArrayList<>();
        for (UserDataItem item : req.getItems()) {
            if (item == null || !StringUtils.hasText(item.getKey())) {
                continue;
            }
            long ts = item.getUpdatedAt() != null ? item.getUpdatedAt() : System.currentTimeMillis();
            items.add(new UserDataItem(item.getKey(), item.getPayload() == null ? "" : item.getPayload(), ts));
        }
        if (items.isEmpty()) {
            return 0;
        }
        return userDataStoreMapper.upsertBatch(items);
    }

    /**
     * 删除数据项。
     *
     * @param key 存储键
     */
    public void delete(String key) {
        userDataStoreMapper.deleteByKey(key);
    }
}
