import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Row, Col, Card, Button, Modal, Form, Input, Typography,
  Empty, Spin, Dropdown, Popconfirm, Tag, Space, message,
  Avatar, Divider, Pagination,
} from 'antd'
import {
  PlusOutlined, EllipsisOutlined, EditOutlined, DeleteOutlined,
  CalendarOutlined, ProjectOutlined, RightOutlined, CheckCircleOutlined,
  TeamOutlined, ClockCircleOutlined,
} from '@ant-design/icons'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { fetchProjects, createProject, updateProject, deleteProject } from '../store/slices/projectsSlice'
import { selectUser } from '../store/slices/authSlice'

const { Title, Text, Paragraph } = Typography

const CARD_COLORS = ['#0052cc', '#00875a', '#6554c0', '#ff5630', '#ff8b00', '#00a3cc', '#0747a6', '#36b37e']
const getColor = (id) => CARD_COLORS[id % CARD_COLORS.length]
const getInitials = (name = '') => name.slice(0, 2).toUpperCase()

export default function Dashboard() {
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const { items: projects, loading, pagination } = useAppSelector((s) => s.projects)
  const currentUser = useAppSelector(selectUser)
  const [modalOpen, setModalOpen] = useState(false)
  const [editTarget, setEditTarget] = useState(null)
  const [form] = Form.useForm()

  useEffect(() => { dispatch(fetchProjects({ page: 0, size: 6 })) }, [dispatch])

  const handlePageChange = (newPage) => {
    // Ant Design Pagination is 1-indexed; Spring is 0-indexed
    dispatch(fetchProjects({ page: newPage - 1, size: pagination.size }))
  }

  const openCreate = () => {
    setEditTarget(null)
    form.resetFields()
    setModalOpen(true)
  }

  const openEdit = (project, e) => {
    e.stopPropagation()
    setEditTarget(project)
    form.setFieldsValue({ name: project.name, description: project.description || '' })
    setModalOpen(true)
  }

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      if (editTarget) {
        await dispatch(updateProject({ id: editTarget.id, ...values })).unwrap()
        message.success('Project updated')
      } else {
        await dispatch(createProject(values)).unwrap()
        message.success('Project created')
      }
      setModalOpen(false)
    } catch (err) {
      if (err?.message) message.error(err.message)
    }
  }

  const handleDelete = async (id, e) => {
    e.stopPropagation()
    try {
      await dispatch(deleteProject(id)).unwrap()
      message.success('Project deleted')
    } catch (err) {
      message.error(err?.message || 'Delete failed')
    }
  }

  const isOwner = (p) => p.createdById === currentUser?.id
  const owned = projects.filter(isOwner).length
  const member = projects.length - owned
  const totalProjects = pagination.totalElements

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="dashboard">
      {/* Welcome banner */}
      <div className="dashboard-banner">
        <div className="dashboard-banner-top">
          <div>
            <Text className="dashboard-banner-label">athenahealth TaskBoard</Text>
            <Title level={3} className="dashboard-banner-title">
              {greeting}, {currentUser?.name?.split(' ')[0] || 'there'}
            </Title>
            <Text className="dashboard-banner-sub">Here's an overview of your projects today.</Text>
          </div>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} className="dashboard-banner-btn">
            New project
          </Button>
        </div>

        {/* Stats strip */}
        <Row gutter={[0, 0]} className="dashboard-stats">
          <Col xs={12} sm={6}>
            <div className="dashboard-stat">
              <div className="dashboard-stat-icon"><ProjectOutlined /></div>
              <div>
                <div className="dashboard-stat-value">{totalProjects}</div>
                <div className="dashboard-stat-label">Total projects</div>
              </div>
            </div>
          </Col>
          <Col xs={12} sm={6}>
            <div className="dashboard-stat">
              <div className="dashboard-stat-icon"><CheckCircleOutlined /></div>
              <div>
                <div className="dashboard-stat-value">{owned}</div>
                <div className="dashboard-stat-label">Owned by you</div>
              </div>
            </div>
          </Col>
          <Col xs={12} sm={6}>
            <div className="dashboard-stat">
              <div className="dashboard-stat-icon"><TeamOutlined /></div>
              <div>
                <div className="dashboard-stat-value">{member}</div>
                <div className="dashboard-stat-label">Shared with you</div>
              </div>
            </div>
          </Col>
          <Col xs={12} sm={6}>
            <div className="dashboard-stat">
              <div className="dashboard-stat-icon"><ClockCircleOutlined /></div>
              <div>
                <div className="dashboard-stat-value">{new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</div>
                <div className="dashboard-stat-label">Today</div>
              </div>
            </div>
          </Col>
        </Row>
      </div>

      {/* Projects section */}
      <div className="dashboard-section">
        <div className="dashboard-section-header">
          <div>
            <Title level={5} className="dashboard-section-title">Your Projects</Title>
            <Text type="secondary" className="dashboard-section-sub">
              {totalProjects === 0 ? 'No projects yet' : `${totalProjects} project${totalProjects !== 1 ? 's' : ''} — click a card to view tasks`}
            </Text>
          </div>
          <Button type="text" icon={<PlusOutlined />} onClick={openCreate} className="dashboard-section-add">
            Add project
          </Button>
        </div>

        {loading ? (
          <div className="dashboard-loading"><Spin size="large" /></div>
        ) : projects.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="No projects yet — create your first one to get started"
            className="dashboard-empty"
          >
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Create my first project</Button>
          </Empty>
        ) : (
          <Row gutter={[20, 20]} className="dashboard-grid">
            {projects.map((project) => {
              const color = getColor(project.id)
              const menuItems = [
                { key: 'edit', label: 'Edit', icon: <EditOutlined />, onClick: (e) => openEdit(project, e) },
                isOwner(project) ? {
                  key: 'delete',
                  label: (
                    <Popconfirm
                      title="Delete this project?"
                      description="All tasks and comments will be permanently deleted."
                      okText="Delete"
                      okType="danger"
                      onConfirm={(e) => handleDelete(project.id, e)}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span style={{ color: '#ff4d4f' }}><DeleteOutlined /> Delete</span>
                    </Popconfirm>
                  ),
                } : null,
              ].filter(Boolean)

              return (
                <Col key={project.id} xs={24} sm={12} xl={8}>
                  <Card hoverable onClick={() => navigate(`/projects/${project.id}`)} className="dashboard-card" bodyStyle={{ padding: 0 }}>
                    <div className="dashboard-card-strip" style={{ background: color }} />
                    <div className="dashboard-card-body">
                      <div className="dashboard-card-head">
                        <div className="dashboard-card-info">
                          <Avatar size={40} style={{ background: color, borderRadius: 8, fontSize: 16, fontWeight: 700 }}>
                            {getInitials(project.name)}
                          </Avatar>
                          <div className="dashboard-card-meta">
                            <Text strong className="dashboard-card-title">{project.name}</Text>
                            {isOwner(project) && <Tag color="blue" className="dashboard-card-tag">Owner</Tag>}
                          </div>
                        </div>
                        <Dropdown menu={{ items: menuItems }} trigger={['click']}>
                          <Button type="text" icon={<EllipsisOutlined />} size="small" onClick={(e) => e.stopPropagation()} className="dashboard-card-menu" />
                        </Dropdown>
                      </div>

                      {project.description ? (
                        <Paragraph type="secondary" ellipsis={{ rows: 2 }} className="dashboard-card-desc">
                          {project.description}
                        </Paragraph>
                      ) : (
                        <Text type="secondary" className="dashboard-card-no-desc">No description provided</Text>
                      )}

                      <Divider className="dashboard-card-divider" />

                      <div className="dashboard-card-footer">
                        <Space size={4}>
                          <CalendarOutlined className="dashboard-card-date-icon" />
                          <Text type="secondary" className="dashboard-card-date">
                            {new Date(project.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </Text>
                        </Space>
                        <Space size={4} className="dashboard-card-view">
                          View tasks <RightOutlined />
                        </Space>
                      </div>
                    </div>
                  </Card>
                </Col>
              )
            })}

            {/* Add project card */}
            <Col xs={24} sm={12} xl={8}>
              <Card hoverable onClick={openCreate} className="dashboard-card dashboard-card-add" bodyStyle={{ padding: 0 }}>
                <div className="dashboard-card-add-body">
                  <div className="dashboard-card-add-icon"><PlusOutlined /></div>
                  <Text className="dashboard-card-add-text">Create new project</Text>
                </div>
              </Card>
            </Col>
          </Row>

          {/* Pagination — only shown when there is more than one page */}
          {pagination.totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}>
              <Pagination
                current={pagination.page + 1}
                pageSize={pagination.size}
                total={pagination.totalElements}
                onChange={handlePageChange}
                showSizeChanger={false}
              />
            </div>
          )}
        )}
      </div>

      <Modal
        title={editTarget ? 'Edit project' : 'Create a new project'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => setModalOpen(false)}
        okText={editTarget ? 'Save changes' : 'Create project'}
        width={480}
        destroyOnClose
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="name" label="Project name" rules={[{ required: true, message: 'Name is required' }]}>
            <Input placeholder="e.g. Q2 Clinical Dashboard" maxLength={100} />
          </Form.Item>
          <Form.Item name="description" label="Description (optional)">
            <Input.TextArea rows={3} placeholder="Brief description of what this project covers…" maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
